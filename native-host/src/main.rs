mod discovery;
mod drivers;
mod framing;
mod pool;
mod protocol;

use crate::pool::SessionPool;
use crate::protocol::{IncomingMessage, OutgoingMessage};
use std::collections::HashMap;
use std::io::{self};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tokio::sync::{Mutex, mpsc};

enum ReaderEvent {
    Frame(Vec<u8>),
    Eof,
    Error(String),
}

fn spawn_stdin_reader() -> mpsc::Receiver<ReaderEvent> {
    let (tx, rx) = mpsc::channel(32);
    std::thread::Builder::new()
        .name("nm-stdin-reader".to_string())
        .spawn(move || {
            let stdin = io::stdin();
            let mut lock = stdin.lock();
            loop {
                match framing::read_frame(&mut lock) {
                    Ok(Some(bytes)) => {
                        if tx.blocking_send(ReaderEvent::Frame(bytes)).is_err() {
                            break;
                        }
                    }
                    Ok(None) => {
                        let _ = tx.blocking_send(ReaderEvent::Eof);
                        break;
                    }
                    Err(err) => {
                        let _ = tx.blocking_send(ReaderEvent::Error(err.to_string()));
                        break;
                    }
                }
            }
        })
        .expect("failed to spawn native messaging reader thread");
    rx
}

fn spawn_stdout_writer() -> mpsc::UnboundedSender<OutgoingMessage> {
    let (tx, mut rx) = mpsc::unbounded_channel::<OutgoingMessage>();
    std::thread::Builder::new()
        .name("nm-stdout-writer".to_string())
        .spawn(move || {
            let stdout = io::stdout();
            let mut lock = stdout.lock();
            while let Some(msg) = rx.blocking_recv() {
                match serde_json::to_vec(&msg) {
                    Ok(bytes) => {
                        if let Err(err) = framing::write_frame(&mut lock, &bytes) {
                            eprintln!("[sayonx-host] stdout write failed: {err}");
                            if bytes.len() >= framing::MAX_HOST_MESSAGE_BYTES {
                                let fallback = OutgoingMessage::Error {
                                    request_id: msg.request_id().to_string(),
                                    message: "返回内容超出 1 MB 通信上限，请缩短输入或更换模型后重试".to_string(),
                                };
                                if let Ok(err_bytes) = serde_json::to_vec(&fallback) {
                                    let _ = framing::write_frame(&mut lock, &err_bytes);
                                }
                            } else {
                                break;
                            }
                        }
                    }
                    Err(err) => {
                        eprintln!("[sayonx-host] serialize failed: {err}");
                    }
                }
            }
        })
        .expect("failed to spawn native messaging writer thread");
    tx
}

#[tokio::main]
async fn main() {
    std::panic::set_hook(Box::new(|info| {
        eprintln!("[sayonx-host panic] {info}");
    }));

    let mut in_rx = spawn_stdin_reader();
    let out_tx = spawn_stdout_writer();
    let pool = SessionPool::new();
    let inflight: Arc<Mutex<HashMap<String, Arc<AtomicBool>>>> =
        Arc::new(Mutex::new(HashMap::new()));

    while let Some(ev) = in_rx.recv().await {
        match ev {
            ReaderEvent::Eof => break,
            ReaderEvent::Error(err) => {
                eprintln!("[sayonx-host] stdin read error: {err}");
                break;
            }
            ReaderEvent::Frame(bytes) => {
                if bytes.is_empty() {
                    continue;
                }
                let msg = match serde_json::from_slice::<IncomingMessage>(&bytes) {
                    Ok(m) => m,
                    Err(err) => {
                        eprintln!("[sayonx-host] invalid incoming JSON: {err}");
                        continue;
                    }
                };

                match msg {
                    IncomingMessage::Ping { request_id } => {
                        let _ = out_tx.send(OutgoingMessage::Pong { request_id });
                    }
                    IncomingMessage::Detect { request_id } => {
                        let pool = Arc::clone(&pool);
                        let out = out_tx.clone();
                        tokio::spawn(async move {
                            let clis = pool.detect_all().await;
                            let _ = out.send(OutgoingMessage::DetectResult { request_id, clis });
                        });
                    }
                    IncomingMessage::Models {
                        request_id,
                        provider,
                    } => {
                        let pool = Arc::clone(&pool);
                        let out = out_tx.clone();
                        tokio::spawn(async move {
                            match pool.list_models(provider).await {
                                Ok(models) => {
                                    let _ = out.send(OutgoingMessage::ModelsResult {
                                        request_id,
                                        provider,
                                        models,
                                    });
                                }
                                Err(err) => {
                                    let _ = out.send(OutgoingMessage::Error {
                                        request_id,
                                        message: err.to_string(),
                                    });
                                }
                            }
                        });
                    }
                    IncomingMessage::Warm {
                        request_id,
                        provider,
                        model,
                    } => {
                        let pool = Arc::clone(&pool);
                        let out = out_tx.clone();
                        tokio::spawn(async move {
                            let ok = pool.warm(provider, model.as_deref()).await.is_ok();
                            let _ = out.send(OutgoingMessage::WarmResult {
                                request_id,
                                provider,
                                ok,
                            });
                        });
                    }
                    IncomingMessage::Cancel { request_id } => {
                        if let Some(flag) = inflight.lock().await.get(&request_id) {
                            flag.store(true, Ordering::Relaxed);
                        }
                    }
                    IncomingMessage::Translate {
                        request_id,
                        provider,
                        model,
                        system,
                        prompt,
                    } => {
                        let cancel = Arc::new(AtomicBool::new(false));
                        inflight
                            .lock()
                            .await
                            .insert(request_id.clone(), Arc::clone(&cancel));

                        let pool = Arc::clone(&pool);
                        let out = out_tx.clone();
                        let inflight_map = Arc::clone(&inflight);
                        tokio::spawn(async move {
                            let req_id_for_delta = request_id.clone();
                            let out_for_delta = out.clone();
                            let res = pool
                                .translate(
                                    provider,
                                    model.as_deref(),
                                    &system,
                                    &prompt,
                                    Arc::clone(&cancel),
                                    |chunk| {
                                        let _ = out_for_delta.send(OutgoingMessage::Delta {
                                            request_id: req_id_for_delta.clone(),
                                            chunk: chunk.to_string(),
                                        });
                                    },
                                )
                                .await;

                            inflight_map.lock().await.remove(&request_id);

                            match res {
                                Ok(text) => {
                                    let _ = out.send(OutgoingMessage::Done { request_id, text });
                                }
                                Err(err) => {
                                    let _ = out.send(OutgoingMessage::Error {
                                        request_id,
                                        message: err.to_string(),
                                    });
                                }
                            }
                        });
                    }
                }
            }
        }
    }

    // Cancel all inflight work and terminate child process trees within Chrome's 2s grace window.
    {
        let map = inflight.lock().await;
        for flag in map.values() {
            flag.store(true, Ordering::Relaxed);
        }
    }
    let _ = tokio::time::timeout(Duration::from_millis(1400), pool.shutdown_all()).await;
}
