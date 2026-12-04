use crate::discovery;
use crate::drivers::acp::AcpSession;
use crate::drivers::codex::CodexSession;
use crate::protocol::{CliKind, CliStatus, ModelInfo};
use anyhow::{Result, anyhow};
use std::collections::HashMap;
use std::sync::Arc;
use std::sync::atomic::AtomicBool;
use std::time::{Duration, Instant};
use tokio::sync::Mutex;

const IDLE_TTL: Duration = Duration::from_secs(240);

pub enum DriverSession {
    Codex(CodexSession),
    Acp(AcpSession),
}

impl DriverSession {
    async fn start(kind: CliKind) -> Result<Self> {
        let bin_path = discovery::find_cli_binary(kind)
            .ok_or_else(|| anyhow!("本机未找到 {} 可执行文件", kind.display_name()))?;
        match kind {
            CliKind::Codex => Ok(Self::Codex(CodexSession::start(&bin_path).await?)),
            CliKind::Antigravity | CliKind::Opencode => {
                Ok(Self::Acp(AcpSession::start(kind, &bin_path).await?))
            }
        }
    }

    async fn warm(&self, model: Option<&str>) -> Result<()> {
        match self {
            Self::Codex(s) => {
                s.warm(model).await;
                Ok(())
            }
            Self::Acp(s) => s.warm(model).await,
        }
    }

    async fn list_models(&self) -> Result<Vec<ModelInfo>> {
        match self {
            Self::Codex(s) => s.list_models().await,
            Self::Acp(s) => s.list_models().await,
        }
    }

    async fn ask(
        &self,
        system: &str,
        user: &str,
        model: Option<&str>,
        cancel: Arc<AtomicBool>,
        on_delta: impl FnMut(&str),
    ) -> Result<String> {
        match self {
            Self::Codex(s) => s.ask(system, user, model, cancel, on_delta).await,
            Self::Acp(s) => s.ask(system, user, model, cancel, on_delta).await,
        }
    }

    async fn shutdown(&self) {
        match self {
            Self::Codex(s) => s.shutdown().await,
            Self::Acp(s) => s.shutdown().await,
        }
    }
}

struct PooledEntry {
    session: Arc<DriverSession>,
    last_used: Instant,
}

pub struct SessionPool {
    idle: Mutex<HashMap<CliKind, PooledEntry>>,
    active: Mutex<Vec<Arc<DriverSession>>>,
}

impl SessionPool {
    pub fn new() -> Arc<Self> {
        let pool = Arc::new(Self {
            idle: Mutex::new(HashMap::new()),
            active: Mutex::new(Vec::new()),
        });

        let reaper_pool = Arc::clone(&pool);
        tokio::spawn(async move {
            let mut interval = tokio::time::interval(Duration::from_secs(30));
            loop {
                interval.tick().await;
                reaper_pool.evict_expired().await;
            }
        });

        pool
    }

    async fn evict_expired(&self) {
        let expired: Vec<Arc<DriverSession>> = {
            let mut map = self.idle.lock().await;
            let keys: Vec<CliKind> = map
                .iter()
                .filter(|(_, entry)| entry.last_used.elapsed() > IDLE_TTL)
                .map(|(k, _)| *k)
                .collect();
            keys.into_iter()
                .filter_map(|k| map.remove(&k).map(|e| e.session))
                .collect()
        };
        for sess in expired {
            sess.shutdown().await;
        }
    }

    async fn acquire(&self, kind: CliKind) -> Result<Arc<DriverSession>> {
        let cached = self.idle.lock().await.remove(&kind).map(|e| e.session);
        let session = match cached {
            Some(s) => s,
            None => Arc::new(DriverSession::start(kind).await?),
        };
        self.active.lock().await.push(Arc::clone(&session));
        Ok(session)
    }

    async fn release(&self, kind: CliKind, session: Arc<DriverSession>, healthy: bool) {
        {
            let mut active = self.active.lock().await;
            active.retain(|s| !Arc::ptr_eq(s, &session));
        }
        if !healthy {
            session.shutdown().await;
            return;
        }
        let evicted = {
            let mut idle = self.idle.lock().await;
            idle.insert(
                kind,
                PooledEntry {
                    session,
                    last_used: Instant::now(),
                },
            )
            .map(|old| old.session)
        };
        if let Some(old) = evicted {
            old.shutdown().await;
        }
    }

    pub async fn detect_all(&self) -> Vec<CliStatus> {
        let (c, a, o) = tokio::join!(
            discovery::detect_one(CliKind::Codex),
            discovery::detect_one(CliKind::Antigravity),
            discovery::detect_one(CliKind::Opencode),
        );
        vec![c, a, o]
    }

    pub async fn list_models(&self, kind: CliKind) -> Result<Vec<ModelInfo>> {
        let session = self.acquire(kind).await?;
        let res = session.list_models().await;
        self.release(kind, session, res.is_ok()).await;
        res
    }

    pub async fn warm(&self, kind: CliKind, model: Option<&str>) -> Result<()> {
        let session = self.acquire(kind).await?;
        let res = session.warm(model).await;
        self.release(kind, session, res.is_ok()).await;
        res
    }

    pub async fn translate(
        &self,
        kind: CliKind,
        model: Option<&str>,
        system: &str,
        prompt: &str,
        cancel: Arc<AtomicBool>,
        on_delta: impl FnMut(&str),
    ) -> Result<String> {
        let session = self.acquire(kind).await?;
        let res = session.ask(system, prompt, model, cancel, on_delta).await;
        self.release(kind, session, res.is_ok()).await;
        res
    }

    pub async fn shutdown_all(&self) {
        let mut all = Vec::new();
        {
            let mut idle = self.idle.lock().await;
            for (_, entry) in idle.drain() {
                all.push(entry.session);
            }
        }
        {
            let mut active = self.active.lock().await;
            all.extend(active.drain(..));
        }
        let mut join_set = tokio::task::JoinSet::new();
        for sess in all {
            join_set.spawn(async move {
                sess.shutdown().await;
            });
        }
        while join_set.join_next().await.is_some() {}
    }
}
