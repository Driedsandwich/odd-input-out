# Odd Input Out: demo video script
<!-- language: en -->
<!-- target_seconds: 140 -->
<!-- pace_min: 100 -->
<!-- pace_max: 150 -->

## S01: The same empty cart gives two different results
- Seconds: 14
- Narration:
  Odd Input Out compares two versions of a function. Here the input is an empty shopping cart. The old function returns zero. The edited one throws an error. This tool found that input on its own.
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
  This is the old code. And this is the edit. An AI assistant could suggest it, and it reads well in a review. The check for an empty list is gone, and reduce was never given a starting value.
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
  I pick a sample pair. I can also paste my own. This edit changes less than to less than or equal. Each dot is one input, run through both versions. The tool takes constants from the code, here five thousand, and tries values around them. Only five thousand itself gives a different answer.
- On-screen text:
  4999 same / 5000 different / 5001 same
- Sources:
  README, input selection; engine result, service fee
- Must-keep conditions:
- Screen action:
  Show both versions of the code, then move along the dots with the arrow keys.

## S04: Equal answers can still hide a change
- Seconds: 27
- Narration:
  In the next pair, many inputs differ, and some are messy. The tool shrinks them to small ones, like zero, one, zero. Both versions return the same top two scores. Look at the list that was passed in. Before, it stays as it was. After, it comes back in a different order. Any code that uses the list later gets the new order.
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
  I can copy a finding as a Vitest test. The same check runs from the command line. This is the empty cart again. With the JSON option, a coding agent can read the result after its own edit.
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
  Two of the nine sample pairs are rewrites meant to change nothing. This is one, and it stays quiet. This is the other, and it stays quiet too. That only means none of the inputs it tried showed a difference.
- On-screen text:
  9 sample pairs / 7 differ / 2 with no finding
- Sources:
  bundled pairs, 104 tests
- Must-keep conditions:
- Screen action:
  Open both equivalent pairs. All dots the same.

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
