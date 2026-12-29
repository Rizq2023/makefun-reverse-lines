// Reverse the lines of a UTF-8 text file, byte for byte.
//
// The input path arrives as the first command-line argument and the
// result goes to standard output. Lines are separated by LF (0x0A);
// a CR byte is ordinary line content and is preserved exactly, as is
// every other byte (multibyte UTF-8, BOM, NUL). Working on the raw
// Buffer instead of decoded text guarantees nothing is normalised.
//
// Line semantics, locked from the brief:
//   - empty input            -> empty output (no newline at all)
//   - "a\nb\nc\n"            -> "c\nb\na\n"
//   - "a\nb" (no final LF)   -> "b\na\n"  (output still ends with LF)
//   - "a\n\n"                -> "\na\n"   (last line is empty, it counts)
//   - "\n"                   -> "\n"      (one empty line)
//   - "a\r\nb\r\n"           -> "b\r\na\r\n" (CR stays inside its line)

import { readFileSync, writeSync } from "node:fs";

const LF = 0x0a;
const newline = Buffer.from([LF]);

function main(): void {
  const path = process.argv[2];
  if (!path) {
    process.stderr.write("usage: node main.ts <input-file>\n");
    process.exitCode = 2;
    return;
  }

  const data = readFileSync(path);
  if (data.length === 0) {
    return; // empty input produces empty output
  }

  // Record the offset where each line starts. A trailing LF terminates
  // the last line; it does not begin an extra empty line after it, so a
  // start offset is only recorded when a byte follows the LF.
  const starts: number[] = [0];
  for (let i = 0; i < data.length; i++) {
    if (data[i] === LF && i + 1 < data.length) {
      starts.push(i + 1);
    }
  }

  // The final line ends at EOF, minus its terminating LF when present.
  const lastEnd =
    data[data.length - 1] === LF ? data.length - 1 : data.length;

  // Emit lines from last to first, each followed by a single LF, so the
  // output always ends with a final newline after the last line. Pieces
  // are flushed in bounded chunks instead of one giant concat, so a
  // 64 MiB input never needs a second full-size copy in memory.
  const FLUSH_AT = 8 * 1024 * 1024;
  let pieces: Buffer[] = [];
  let pending = 0;
  const flush = (): void => {
    if (pieces.length === 0) return;
    const chunk = Buffer.concat(pieces, pending);
    let written = 0;
    while (written < chunk.length) {
      // writeSync may accept fewer bytes than offered on a pipe.
      written += writeSync(1, chunk, written, chunk.length - written);
    }
    pieces = [];
    pending = 0;
  };
  for (let k = starts.length - 1; k >= 0; k--) {
    const start = starts[k];
    const end = k + 1 < starts.length ? starts[k + 1] - 1 : lastEnd;
    if (end > start) {
      pieces.push(data.subarray(start, end));
      pending += end - start;
    }
    pieces.push(newline);
    pending += 1;
    if (pending >= FLUSH_AT) flush();
  }
  flush();
}

main();
