import { connect } from 'node:net';
import type { MalwareScanner, ScanResult } from './malware-scanner';

const CHUNK = 64 * 1024;

/**
 * Talks to clamd (the ClamAV sidecar) over TCP using the INSTREAM command:
 * length-prefixed chunks, then a zero-length chunk. clamd answers
 * "stream: OK" or "stream: <signature> FOUND".
 */
export class ClamAvScanner implements MalwareScanner {
  constructor(
    private readonly host: string,
    private readonly port: number,
    private readonly timeoutMs = 30_000,
  ) {}

  scan(file: Buffer): Promise<ScanResult> {
    return new Promise((resolve, reject) => {
      const socket = connect({ host: this.host, port: this.port });
      const replies: Buffer[] = [];
      socket.setTimeout(this.timeoutMs, () => socket.destroy(new Error('ClamAV scan timed out')));
      socket.on('error', reject);
      socket.on('data', (d) => replies.push(d));
      socket.on('end', () => {
        const reply = Buffer.concat(replies).toString('utf8').replace(/\0/g, '').trim();
        if (/: OK$/.test(reply)) return resolve({ clean: true });
        const found = reply.match(/: (.+) FOUND$/);
        if (found) return resolve({ clean: false, signature: found[1]! });
        reject(new Error(`Unexpected ClamAV reply: ${reply.slice(0, 200)}`));
      });
      socket.on('connect', () => {
        socket.write('zINSTREAM\0');
        for (let i = 0; i < file.length; i += CHUNK) {
          const chunk = file.subarray(i, i + CHUNK);
          const len = Buffer.alloc(4);
          len.writeUInt32BE(chunk.length);
          socket.write(len);
          socket.write(chunk);
        }
        socket.end(Buffer.alloc(4)); // zero-length chunk ends the stream
      });
    });
  }
}
