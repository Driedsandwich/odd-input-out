# Odd Input Out

Which input makes the two versions of this function behave differently?

## Hierarchy in greyscale

- Put the tool name on the top edge. Give Run comparison the primary control style and keep it beside example selection. Put the regression test disclosure in the finding panel.
- Lead the result with the tried and differing counts. Give the trial field the left side and its linked finding the right side.
- Use a filled circle, filled diamond and open square for matching, differing and inconclusive trials. Ring the selected dot and route its connector between rows of marks to the finding.
- Put the editable source pair just below the field. Label changed lines by number and give them a neutral background and edge mark. Keep the trial list as a text alternative.

## Colour and contrast

| Role | Hex | Use |
| --- | --- | --- |
| Paper | `#FFFFFF` | Page, inputs and finding ground |
| Surface | `#F5F6F7` | Trial field and control surfaces |
| Ink | `#171C22` | Headings, outcomes, source text, primary Run comparison button and field focus outline |
| Secondary ink | `#4E5965` | Labels, help and inconclusive squares |
| Neutral mark | `#687682` | Matching dots, control outlines and changed-line edge marks |
| Rule | `#CBD1D7` | Nonessential dividers |
| Vermilion | `#A13119` | Differing count, diamonds, selected ring, finding label and connector, plus general focus and error outlines |
| Difference tint | `#FCF1ED` | Background behind the finding label |
| Source change | `#E7EAED` | Background behind changed code lines |

Keep vermilion as the accent because it makes behavioural differences easy to locate in the neutral trial field. The count, diamond shape and written finding identify the difference, and the ring and connector identify the selected trial. The neutral source marks distinguish changed code from observed behaviour.
Text contrast is at least 6.38:1 across the intended surfaces. Source text on the changed-line background is 14.19:1, and the edge mark is 4.66:1 against white. Matching dots are 4.31:1 on the field, inconclusive squares 6.60:1, and differing marks and connectors at least 6.54:1.
Use system colours for forced-colors marks, source underlines and focus. Skip the one-second reveal when reduced motion is requested.

## Type and space

- System sans for the interface and system monospace for source, calls and outcomes.
- 36–58 px counts, 26 px wordmark, 20–24 px headings, 18 px reduced call and 17 px main outcomes.
- 16 px body and controls. 14 px for source, changed-line labels, the export disclosure and error details.
- Use a 4 px spacing step. Give controls at least 40 px of height, plot and panel a 36 px desktop gutter and the stacked layout a 16 px gutter.

## What moved or disappeared

- Replaced the repeated result heading and count sentence with two large counts. Kept the status announcement for assistive technology.
- Folded examples into a picker and uncommon run settings into a disclosure to keep the comparison above the code.
- Folded the written trials and generated test into disclosures so they remain available without dominating the overview.
- Hid the finding selector for a single finding and the argument comparison when neither version changes an argument.
