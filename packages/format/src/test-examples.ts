// Examples from docs/walkthrough-format.md, sections 11.1 and 11.2.
// Shared by tests only; not exported from index.ts.
export const example1 = {
  format: "cellwalker-walkthrough",
  version: "0.1",
  readingDirection: "ltr",
  defaults: {
    background: "#000000",
    transitionMs: 400,
    showFullPage: "none",
  },
  pages: [
    {
      file: "001.jpg",
      width: 1988,
      height: 3056,
      sha256:
        "3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b8550",
    },
    {
      file: "002.jpg",
      width: 1988,
      height: 3056,
      sha256:
        "a1f3c8d2e4b5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f",
    },
  ],
  views: [
    {
      id: "cover",
      pages: ["001.jpg"],
      cells: [],
    },
    {
      id: "p2",
      pages: ["002.jpg"],
      showFullPage: "after",
      cells: [
        {
          id: "p2-1",
          shape: {
            type: "rect",
            x: 0.03,
            y: 0.03,
            w: 0.59,
            h: 0.3,
          },
        },
        {
          id: "p2-2",
          shape: {
            type: "polygon",
            points: [
              [0.03, 0.35],
              [0.62, 0.35],
              [0.62, 0.62],
              [0.03, 0.7],
            ],
          },
        },
        {
          id: "p2-reveal",
          shape: {
            type: "full",
          },
          transitionMs: 900,
        },
        {
          id: "p2-3",
          shape: {
            type: "polygon",
            points: [
              [0.03, 0.72],
              [0.62, 0.64],
              [0.62, 0.97],
              [0.03, 0.97],
            ],
          },
        },
      ],
    },
  ],
};

export const example2 = {
  format: "cellwalker-walkthrough",
  version: "0.1",
  readingDirection: "rtl",
  defaults: {
    background: "#111111",
    transitionMs: 350,
    showFullPage: "before",
  },
  pages: [
    {
      file: "009.png",
      width: 1200,
      height: 1800,
    },
    {
      file: "010.png",
      width: 1200,
      height: 1800,
    },
    {
      file: "011.png",
      width: 1200,
      height: 1800,
    },
  ],
  views: [
    {
      id: "p9",
      pages: ["009.png"],
      showFullPage: "none",
      cells: [
        {
          shape: {
            type: "rect",
            x: 0.33,
            y: 0.02,
            w: 0.32,
            h: 0.4,
          },
        },
        {
          shape: {
            type: "rect",
            x: 0.02,
            y: 0.02,
            w: 0.3,
            h: 0.4,
          },
        },
        {
          shape: {
            type: "polygon",
            points: [
              [0.02, 0.44],
              [0.65, 0.44],
              [0.65, 0.98],
              [0.02, 0.9],
            ],
          },
        },
      ],
    },
    {
      id: "spread-10-11",
      pages: ["010.png", "011.png"],
      showFullPage: "both",
      cells: [
        {
          id: "gutter",
          shape: {
            type: "polygon",
            points: [
              [0.3, 0.03],
              [1.31, 0.03],
              [1.31, 0.45],
              [0.3, 0.52],
            ],
          },
        },
        {
          shape: {
            type: "rect",
            x: 0.69,
            y: 0.5,
            w: 0.62,
            h: 0.47,
          },
        },
        {
          id: "reveal",
          shape: {
            type: "rect",
            x: 0.02,
            y: 0.55,
            w: 0.64,
            h: 0.42,
          },
          background: "#ffffff",
          transitionMs: 1200,
        },
      ],
    },
  ],
};
