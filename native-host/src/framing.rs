use anyhow::{Result, bail};
use std::io::{Read, Write};

/// Chrome enforces a 1 MB ceiling on host -> browser Native Messaging payloads.
pub const MAX_HOST_MESSAGE_BYTES: usize = 1_048_576;
/// Browser -> host limit is 64 MiB per Chrome docs.
const MAX_INCOMING_BYTES: usize = 64 * 1024 * 1024;

/// Reads one length-prefixed Native Messaging frame. Returns `Ok(None)` on clean EOF.
pub fn read_frame<R: Read>(reader: &mut R) -> Result<Option<Vec<u8>>> {
    let mut len_buf = [0u8; 4];
    match reader.read(&mut len_buf[..1])? {
        0 => return Ok(None),
        1 => {}
        _ => unreachable!(),
    }
    reader.read_exact(&mut len_buf[1..])?;
    let len = u32::from_ne_bytes(len_buf) as usize;
    if len == 0 {
        return Ok(Some(Vec::new()));
    }
    if len > MAX_INCOMING_BYTES {
        bail!("incoming native message exceeds 64 MiB limit ({len} bytes)");
    }
    let mut payload = vec![0u8; len];
    reader.read_exact(&mut payload)?;
    Ok(Some(payload))
}

/// Writes one length-prefixed Native Messaging frame, verifying the 1 MB host limit first.
pub fn write_frame<W: Write>(writer: &mut W, payload: &[u8]) -> Result<()> {
    if payload.len() >= MAX_HOST_MESSAGE_BYTES {
        bail!(
            "outgoing native message exceeds Chrome 1 MB limit ({} bytes)",
            payload.len()
        );
    }
    let len_bytes = (payload.len() as u32).to_ne_bytes();
    writer.write_all(&len_bytes)?;
    writer.write_all(payload)?;
    writer.flush()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn roundtrip_and_clean_eof() {
        let mut buf = Vec::new();
        let msg = br#"{"type":"pong","requestId":"1"}"#;
        write_frame(&mut buf, msg).expect("write should succeed");

        let mut cursor = Cursor::new(buf);
        let read_back = read_frame(&mut cursor).expect("read should succeed");
        assert_eq!(read_back.as_deref(), Some(msg.as_slice()));

        let eof = read_frame(&mut cursor).expect("eof should be Ok(None)");
        assert_eq!(eof, None);
    }

    #[test]
    fn rejects_host_messages_reaching_1mb() {
        let mut buf = Vec::new();
        let oversized = vec![b'a'; MAX_HOST_MESSAGE_BYTES];
        let err = write_frame(&mut buf, &oversized).expect_err("must reject >= 1MB");
        assert!(err.to_string().contains("1 MB"));
        assert!(buf.is_empty());
    }
}
