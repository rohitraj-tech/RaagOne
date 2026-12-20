# Local library and playlists

Choose only audio you own or have permission to use. Each selection processes the first 500 files within a 1 GiB total budget. RaagOne checks extensions and container headers before hashing and reports skipped files. See the [format and privacy limits](threat-model.md). A valid header does not guarantee that a browser can decode the file.

On shared devices use separate browser profiles. **Settings → Reset local data** requires confirmation and removes the entire RaagOne database. Close other RaagOne tabs first. Playlist exports and original files remain on disk.

IndexedDB schema version 2 adds a track catalog with a unique fingerprint index. The upgrade copies version 1 track records from the playback checkpoint while keeping their IDs, saved audio, queue order, playback position, and preferences. Playback checkpoints now store queue and history separately from the catalog. Audio bytes and catalog records are written together in a single transaction. If a transaction fails, selected files remain available for the current tab and are excluded from the saved offline count. [IndexedDB transactions and upgrades](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API/Using_IndexedDB)

Imports hash file bytes in fixed-size chunks. A renamed byte-identical file reuses its existing record. For migrated records without fingerprints, imports check the bytes of same-size candidates before attaching a fingerprint to the existing ID. Files with the same tags but different bytes remain separate. If a fingerprinted file is missing, reimporting its bytes restores the original record and any references. Audio files stay on the device.

The metadata reader supports ordinary ID3v2.3 and ID3v2.4 text frames and WAV RIFF INFO title, artist, and album fields within the first 512 KiB. It bounds tag offsets and field sizes. Unsupported, malformed or absent fields fall back to the filename and leave artist and album blank. The browser still decides whether the audio can play. [ID3 frame reference](https://id3.org/id3v2.4.0-frames) [RIFF chunk reference](https://learn.microsoft.com/en-us/windows/win32/multimedia/resource-interchange-file-format-services)

Playlist changes and favorites update the latest preference record in a read-write transaction. The recently played list stores up to 30 distinct tracks in most-recent order and records actual playback starts. Queue edits can move, remove or add library tracks independently of files and saved playlists.

A playlist export contains versioned JSON with its name, track order, title, optional artist and album, and available file fingerprints. Imports are limited to 1 MiB and 1,000 entries. Invalid JSON or invalid fields reject the entire import. A valid playlist links to local tracks by fingerprint or unambiguous metadata, and reports unmatched entries. Import the corresponding audio before importing a playlist if you want to retain all its tracks. The transfer contains metadata only.

Choose **Remove from library** on a track and confirm to delete its stored audio, download, catalog record, favorite and playlist memberships in the active library. Removing a queue entry only changes playback order. Removing the current track stops its playback. Original files and exported metadata remain on disk.

Existing installations reuse their original database without copying audio. Fresh installations use `raagone-playback` when enumeration is supported. Older browsers without enumeration use the legacy name. If both databases exist, RaagOne opens the current library by default. Switch between them from Library or Settings. Switching uses session storage and reloads the tab. The two libraries stay separate so conflicting IDs, settings and authorizations are preserved. Earlier playlist exports remain readable.

Confirmed reset targets both app databases, including stored period totals, and clears both session budget keys in connected tabs. Wait for completion and close older tabs if prompted. A failure may leave a partial reset. Retry before sharing the device.
