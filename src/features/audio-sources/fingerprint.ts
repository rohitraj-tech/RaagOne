const chunkSize = 1024 * 1024;

export async function fingerprint(file: Blob): Promise<string> {
  // Fixed-size chunks bound memory. Each digest commits to the preceding chunks
  // as well as the current bytes, so file names and timestamps do not affect identity.
  let digest = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new Uint8Array()),
  );
  for (let offset = 0; offset < file.size; offset += chunkSize) {
    const chunk = new Uint8Array(
      await file.slice(offset, offset + chunkSize).arrayBuffer(),
    );
    const input = new Uint8Array(digest.length + chunk.length);
    input.set(digest);
    input.set(chunk, digest.length);
    digest = new Uint8Array(await crypto.subtle.digest('SHA-256', input));
  }
  return (
    'sha256-chain-v1:' +
    Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('')
  );
}
