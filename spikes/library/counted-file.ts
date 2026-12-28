// A File stand-in for `openCbz` that counts reads and can combine them. On
// Android every read seems to cost about the same, however small it is.

interface Range {
  start: number;
  end: number;
  bytes: Promise<ArrayBuffer>;
}

export class CountedFile {
  readonly size: number;
  /** Reads sent to the real file. */
  reads = 0;
  /** With `combine`, a new read fetches at least this many bytes. */
  readAhead = 0;
  readonly #file: File;
  readonly #combine: boolean;
  #kept: Range[] = [];

  constructor(file: File, combine: boolean) {
    this.#file = file;
    this.#combine = combine;
    this.size = file.size;
  }

  /** Only `arrayBuffer` and `stream` work on the result; `openCbz` uses no more. */
  slice(start = 0, end = this.size): Blob {
    const from = Math.min(start < 0 ? this.size + start : start, this.size);
    const to = Math.min(end < 0 ? this.size + end : end, this.size);
    const arrayBuffer = () => this.#read(from, to);
    const stream = () =>
      new ReadableStream<Uint8Array>({
        async start(controller) {
          const bytes = await arrayBuffer();
          if (bytes.byteLength > 0) controller.enqueue(new Uint8Array(bytes));
          controller.close();
        },
      });
    return { size: to - from, arrayBuffer, stream } as unknown as Blob;
  }

  arrayBuffer(): Promise<ArrayBuffer> {
    return this.#read(0, this.size);
  }

  stream(): ReadableStream {
    return this.slice().stream();
  }

  /** Drops the bytes kept for later reads. */
  release(): void {
    this.#kept = [];
  }

  async #read(start: number, end: number): Promise<ArrayBuffer> {
    if (!this.#combine) {
      this.reads++;
      return this.#file.slice(start, end).arrayBuffer();
    }
    let range = this.#kept.find(
      (kept) => kept.start <= start && end <= kept.end,
    );
    if (!range) {
      this.reads++;
      const last = Math.min(Math.max(end, start + this.readAhead), this.size);
      const bytes = this.#file.slice(start, last).arrayBuffer();
      range = { start, end: last, bytes };
      this.#kept.push(range);
    }
    return (await range.bytes).slice(start - range.start, end - range.start);
  }
}
