function tokens(text: string) {
  // Keep signed numbers, decimals and contractions together when comparing answers.
  return Array.from(
    text.matchAll(
      /[+−-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+−-]?\d+)?|[\p{L}\p{N}][\p{L}\p{M}\p{N}]*(?:['’‑-][\p{L}\p{N}][\p{L}\p{M}\p{N}]*)*/gu,
    ),
    ({ 0: word, index }) => ({
      word,
      key: word.normalize().replaceAll("’", "'").replaceAll("−", "-"),
      index,
    }),
  );
}

export function modelAnswerDifferences(model: string, answer: string) {
  const expected = tokens(model);
  const submitted = tokens(answer);
  const shared = Array.from(
    { length: expected.length + 1 },
    () => new Uint16Array(submitted.length + 1),
  );

  // Find the longest sequence of shared tokens so a typo, omission or extra word
  // does not shift the rest of the comparison.
  for (let i = expected.length - 1; i >= 0; i--) {
    for (let j = submitted.length - 1; j >= 0; j--) {
      shared[i][j] =
        expected[i].key === submitted[j].key
          ? 1 + shared[i + 1][j + 1]
          : Math.max(shared[i + 1][j], shared[i][j + 1]);
    }
  }

  const differences: { start: number; end: number }[] = [];
  let i = 0;
  let j = 0;
  while (i < expected.length) {
    const { word, key, index } = expected[i];
    if (key === submitted[j]?.key) {
      i++;
      j++;
    } else if (j < submitted.length && shared[i][j + 1] > shared[i + 1][j]) {
      j++;
    } else {
      differences.push({ start: index, end: index + word.length });
      i++;
    }
  }
  return differences;
}
