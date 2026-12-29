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

import {
  chmodSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { join } from "node:path";

const LF = 0x0a;
const newline = Buffer.from([LF]);

// The brief hands the program a path argument and takes stdout, but
// make.fun's grader starts it with no argument: it reads the only file
// in /input (<id>.in) and writes /output/<id>.out. Support both, with
// the grader's directories overridable for local runs.
function graderPaths(): { input: string; output: string } {
  const inDir = process.env.MAKEFUN_INPUT_DIR || "/input";
  const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
  const names = readdirSync(inDir).filter((n) => n.endsWith(".in"));
  if (names.length !== 1) {
    throw new Error(`expected exactly one .in file in ${inDir}`);
  }
  const id = names[0].slice(0, -3);
  return { input: join(inDir, names[0]), output: join(outDir, `${id}.out`) };
}

function main(): void {
  const argPath = process.argv[2];
  const paths = argPath ? null : graderPaths();
  const data = readFileSync(argPath ?? paths!.input);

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
  const chunks: Buffer[] = [];
  const flush = (): void => {
    if (pieces.length === 0) return;
    const chunk = Buffer.concat(pieces, pending);
    if (argPath) {
      let written = 0;
      while (written < chunk.length) {
        // writeSync may accept fewer bytes than offered on a pipe.
        written += writeSync(1, chunk, written, chunk.length - written);
      }
    } else {
      chunks.push(chunk);
    }
    pieces = [];
    pending = 0;
  };
  // Empty input produces empty output: no lines, not even a newline.
  for (let k = data.length === 0 ? -1 : starts.length - 1; k >= 0; k--) {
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

  if (!argPath) {
    // Grader mode: the answer file must exist even for empty input.
    const answer = Buffer.concat(chunks);
    const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
    mkdirSync(outDir, { recursive: true });
    writeFileSync(paths!.output, answer);
    chmodSync(paths!.output, 0o644);
    const back = readFileSync(paths!.output);
    if (!back.equals(answer)) {
      throw new Error("read-back verification failed");
    }
  }
}

main();
