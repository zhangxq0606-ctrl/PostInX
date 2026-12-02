use crate::discovery;
use anyhow::{Context, Result, anyhow};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, ChildStdin, Command};
use tokio::sync::{Mutex, mpsc, oneshot};

pub struct RpcTransport {
    include_jsonrpc: bool,
    next_id: AtomicU64,
    stdin: Mutex<ChildStdin>,
    pending: Arc<Mutex<HashMap<u64, oneshot::Sender<Result<Value>>>>>,
    events_rx: Mutex<mpsc::UnboundedReceiver<Value>>,
    closed: AtomicBool,
    child: Mutex<Child>,
}

impl RpcTransport {
    pub fn spawn(mut command: Command, include_jsonrpc: bool, tag: &'static str) -> Result<Arc<Self>> {
        let mut child = command
            .spawn()
            .with_context(|| format!("无法启动 {tag} 子进程"))?;

        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| anyhow!("{tag} 缺少 stdin 管道"))?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| anyhow!("{tag} 缺少 stdout 管道"))?;
        let stderr = child.stderr.take();

        let pending: Arc<Mutex<HashMap<u64, oneshot::Sender<Result<Value>>>>> =
            Arc::new(Mutex::new(HashMap::new()));
        let (events_tx, events_rx) = mpsc::unbounded_channel();

        if let Some(err_pipe) = stderr {
            tokio::spawn(async move {
                let mut lines = BufReader::new(err_pipe).lines();
                while let Ok(Some(line)) = lines.next_line().await {
                    if !line.trim().is_empty() {
                        eprintln!("[{tag} stderr] {line}");
                    }
                }
            });
        }

        let pending_reader = Arc::clone(&pending);
        tokio::spawn(async move {
            let mut lines = BufReader::new(stdout).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                let trimmed = line.trim();
                if trimmed.is_empty() {
                    continue;
                }
                let Ok(val) = serde_json::from_str::<Value>(trimmed) else {
                    eprintln!("[{tag} non-json stdout] {trimmed}");
                    continue;
                };

                // Route JSON-RPC responses (have `id` and no `method`) to pending callers.
                let is_response = val.get("id").and_then(|v| v.as_u64()).is_some()
                    && val.get("method").is_none();
                if is_response {
                    let id = val["id"].as_u64().unwrap();
                    if let Some(tx) = pending_reader.lock().await.remove(&id) {
                        if let Some(err_obj) = val.get("error") {
                            let msg = err_obj
                                .get("message")
                                .and_then(|m| m.as_str())
                                .unwrap_or("RPC error")
                                .to_string();
                            let _ = tx.send(Err(anyhow!(msg)));
                        } else {
                            let _ = tx.send(Ok(val.get("result").cloned().unwrap_or(Value::Null)));
                        }
                    }
                    continue;
                }

                let _ = events_tx.send(val);
            }

            // Fail any inflight requests on stdout EOF so callers never hang.
            let mut map = pending_reader.lock().await;
            for (_, tx) in map.drain() {
                let _ = tx.send(Err(anyhow!("{tag} 进程意外退出")));
            }
        });

        Ok(Arc::new(Self {
            include_jsonrpc,
            next_id: AtomicU64::new(1),
            stdin: Mutex::new(stdin),
            pending,
            events_rx: Mutex::new(events_rx),
            closed: AtomicBool::new(false),
            child: Mutex::new(child),
        }))
    }

    async fn write_line(&self, payload: &Value) -> Result<()> {
        if self.closed.load(Ordering::Relaxed) {
            return Err(anyhow!("RPC 通道已关闭"));
        }
        let mut line = serde_json::to_string(payload)?;
        line.push('\n');
        let mut guard = self.stdin.lock().await;
        guard.write_all(line.as_bytes()).await?;
        guard.flush().await?;
        Ok(())
    }

    pub async fn call(&self, method: &str, params: Value, timeout: Duration) -> Result<Value> {
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let (tx, rx) = oneshot::channel();
        self.pending.lock().await.insert(id, tx);

        let mut payload = json!({
            "id": id,
            "method": method,
            "params": params,
        });
        if self.include_jsonrpc {
            payload["jsonrpc"] = json!("2.0");
        }

        if let Err(err) = self.write_line(&payload).await {
            self.pending.lock().await.remove(&id);
            return Err(err);
        }

        match tokio::time::timeout(timeout, rx).await {
            Ok(Ok(res)) => res,
            Ok(Err(_)) => Err(anyhow!("RPC 响应通道已关闭")),
            Err(_) => {
                self.pending.lock().await.remove(&id);
                Err(anyhow!("调用 {method} 超时（{} 秒）", timeout.as_secs()))
            }
        }
    }

    pub async fn notify(&self, method: &str, params: Value) -> Result<()> {
        let mut payload = json!({
            "method": method,
            "params": params,
        });
        if self.include_jsonrpc {
            payload["jsonrpc"] = json!("2.0");
        }
        self.write_line(&payload).await
    }

    pub async fn reply_result(&self, id: &Value, result: Value) -> Result<()> {
        let mut payload = json!({
            "id": id,
            "result": result,
        });
        if self.include_jsonrpc {
            payload["jsonrpc"] = json!("2.0");
        }
        self.write_line(&payload).await
    }

    pub async fn reply_error(&self, id: &Value, code: i64, message: &str) -> Result<()> {
        let mut payload = json!({
            "id": id,
            "error": { "code": code, "message": message },
        });
        if self.include_jsonrpc {
            payload["jsonrpc"] = json!("2.0");
        }
        self.write_line(&payload).await
    }

    pub async fn next_event(&self, timeout: Duration) -> Option<Value> {
        let mut rx = self.events_rx.lock().await;
        tokio::time::timeout(timeout, rx.recv()).await.ok().flatten()
    }

    pub async fn drain_events(&self) {
        let mut rx = self.events_rx.lock().await;
        while rx.try_recv().is_ok() {}
    }

    pub async fn shutdown(&self) {
        if self.closed.swap(true, Ordering::SeqCst) {
            return;
        }
        let mut child = self.child.lock().await;
        discovery::kill_process_tree(&mut child).await;
    }
}
