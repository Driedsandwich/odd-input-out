# Odd Input Out: demo video script
<!-- language: en -->
<!-- target_seconds: 140 -->
<!-- pace_min: 100 -->
<!-- pace_max: 150 -->

## S01: The same empty cart gives two different results
- Seconds: 14
- Narration:
  An empty shopping cart. The old function returns zero. The edited one throws an error. This tool found that input on its own.
- On-screen text:
  [] / Before: 0 / After: throws
- Sources:
  engine result, first example
- Must-keep conditions:
- Screen action:
  Page open on the first example. Dots fill in, one differs, the panel opens.

## S02: The change looks like a clean-up
- Seconds: 20
- Narration:
  Here is the edit. An AI assistant could suggest it, and it reads well in a review. The check for an empty list is gone, and reduce was never given a starting value.
- On-screen text:
  items.length === 0 ? 0 : items.reduce(…)  /  items.reduce(…)
- Sources:
  sample pair
- Must-keep conditions:
- Screen action:
  Zoom on the two code versions, mark the removed part.

## S03: Each dot is one input that was run
- Seconds: 27
- Narration:
  I pick a sample pair, or paste my own, and press compare. Each dot is one input, run through both. The tool guesses what the arguments look like, takes constants from the code, and tries values around them. Then it shrinks the input to a small case.
- On-screen text:
  5000 → 4999, 5000, 5001
- Sources:
  README, input selection
- Must-keep conditions:
- Screen action:
  Press Compare. Move along the dots with the arrow keys.

## S04: Equal answers can still hide a change
- Seconds: 27
- Narration:
  This pair returns the same top two scores. Look at the list that was passed in. Before, it stays as it was. After, it comes back in a different order. Any code that uses the list later gets the new order.
- On-screen text:
  Same return value. Argument 1: [0, 1, 0] → [1, 0, 0]
- Sources:
  engine result, top([0, 1, 0])
- Must-keep conditions:
- Screen action:
  Open the top-two example. Panel shows return values, then the argument.

## S05: The finding becomes a test
- Seconds: 18
- Narration:
  I can copy a finding as a Vitest test. The same check runs from the command line. With the JSON option, a coding agent can read the result after its own edit.
- On-screen text:
  npm run cli -- examples/before.ts examples/after.ts
- Sources:
  CLI run
- Must-keep conditions:
- Screen action:
  Copy the test, then a real terminal run with its exit code.

## S06: No finding is not a proof
- Seconds: 20
- Narration:
  Two of the nine sample pairs are rewrites that change nothing, and it stays quiet on both. That only means none of the inputs it tried showed a difference.
- On-screen text:
  9 sample pairs / 7 differ / 2 with no finding
- Sources:
  bundled pairs, 104 tests
- Must-keep conditions:
- Screen action:
  Open an equivalent pair. All dots the same.

## S07: It runs small functions without imports
- Seconds: 14
- Narration:
  It works on one self-contained function at a time. It runs the code you paste, so use code you trust. You still decide which version is right.
- On-screen text:
  Self-contained functions / Code you trust
- Sources:
  LIMITS.md
- Must-keep conditions:
- Screen action:
  Back to the empty cart.
