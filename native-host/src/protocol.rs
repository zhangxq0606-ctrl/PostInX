use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CliKind {
    Codex,
    Antigravity,
    Opencode,
}

impl CliKind {
    pub fn id(self) -> &'static str {
        match self {
            CliKind::Codex => "codex",
            CliKind::Antigravity => "antigravity",
            CliKind::Opencode => "opencode",
        }
    }

    pub fn exe_name(self) -> &'static str {
        match self {
            CliKind::Codex => "codex",
            CliKind::Antigravity => "agy",
            CliKind::Opencode => "opencode",
        }
    }

    pub fn display_name(self) -> &'static str {
        match self {
            CliKind::Codex => "Codex",
            CliKind::Antigravity => "Antigravity",
            CliKind::Opencode => "OpenCode",
        }
    }
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CliStatus {
    pub kind: CliKind,
    pub installed: bool,
    pub path: Option<String>,
    pub version: Option<String>,
    /// ready | needsLogin | unknown | missing
    pub login: &'static str,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelInfo {
    pub id: String,
    pub label: String,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum IncomingMessage {
    Ping {
        #[serde(rename = "requestId")]
        request_id: String,
    },
    Detect {
        #[serde(rename = "requestId")]
        request_id: String,
    },
    Models {
        #[serde(rename = "requestId")]
        request_id: String,
        provider: CliKind,
    },
    Warm {
        #[serde(rename = "requestId")]
        request_id: String,
        provider: CliKind,
        model: Option<String>,
    },
    Translate {
        #[serde(rename = "requestId")]
        request_id: String,
        provider: CliKind,
        model: Option<String>,
        system: String,
        prompt: String,
    },
    Cancel {
        #[serde(rename = "requestId")]
        request_id: String,
    },
}

#[derive(Debug, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum OutgoingMessage {
    Pong {
        #[serde(rename = "requestId")]
        request_id: String,
    },
    DetectResult {
        #[serde(rename = "requestId")]
        request_id: String,
        clis: Vec<CliStatus>,
    },
    ModelsResult {
        #[serde(rename = "requestId")]
        request_id: String,
        provider: CliKind,
        models: Vec<ModelInfo>,
    },
    WarmResult {
        #[serde(rename = "requestId")]
        request_id: String,
        provider: CliKind,
        ok: bool,
    },
    Delta {
        #[serde(rename = "requestId")]
        request_id: String,
        chunk: String,
    },
    Done {
        #[serde(rename = "requestId")]
        request_id: String,
        text: String,
    },
    Error {
        #[serde(rename = "requestId")]
        request_id: String,
        message: String,
    },
}

impl OutgoingMessage {
    pub fn request_id(&self) -> &str {
        match self {
            OutgoingMessage::Pong { request_id }
            | OutgoingMessage::DetectResult { request_id, .. }
            | OutgoingMessage::ModelsResult { request_id, .. }
            | OutgoingMessage::WarmResult { request_id, .. }
            | OutgoingMessage::Delta { request_id, .. }
            | OutgoingMessage::Done { request_id, .. }
            | OutgoingMessage::Error { request_id, .. } => request_id,
        }
    }
}
