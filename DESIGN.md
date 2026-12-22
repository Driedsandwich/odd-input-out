# Odd Input Out

Which input makes the two versions of this function behave differently?

## Hierarchy in greyscale

- Put the tool name and export action on the top edge. Follow with example selection and Run comparison.
- Lead the result with the tried and differing counts. Give the trial field the left side and its linked finding the right side.
- Use a filled circle, filled diamond and open square for matching, differing and inconclusive trials. Outline the selected finding’s diamonds and draw a line from its representative.
- Put the editable source pair just below the field. Keep the trial list as a text alternative.

## Colour and contrast

| Role | Hex | Use |
| --- | --- | --- |
| Paper | `#FFFFFF` | Page, inputs and finding ground |
| Surface | `#F5F6F7` | Trial field and control surfaces |
| Ink | `#171C22` | Headings, outcomes and export button |
| Secondary ink | `#4E5965` | Labels, help and inconclusive squares |
| Neutral mark | `#687682` | Matching dots and control outlines |
| Rule | `#CBD1D7` | Nonessential dividers |
| Difference | `#A13119` | Differing count, diamonds, finding label and connector |
| Difference tint | `#FCF1ED` | Background behind the finding label |

Rust draws attention to a behavioural difference. The diamond, ring, connector and written result repeat that meaning.
Text contrast is at least 6.38:1 across the intended surfaces. Matching dots are 4.31:1 on the field, inconclusive squares 6.60:1, and differing marks and connectors at least 6.54:1.
Use system colours for forced-colors marks and focus. Skip the 1.5-second reveal when reduced motion is requested.

## Type and space

- System sans for the interface and system monospace for source, calls and outcomes.
- 36–58 px counts, 26 px wordmark, 20–24 px headings, 18 px reduced call and 17 px main outcomes.
- 16 px body, labels and controls. 14 px for source, error details and supplementary code.
- Use a 4 px spacing step. Give controls at least 40 px of height, plot and panel a 36 px desktop gutter and the stacked layout a 16 px gutter.

## What moved or disappeared

- Replaced the repeated result heading and count sentence with two large counts. Kept the status announcement for assistive technology.
- Folded examples into a picker and uncommon run settings into a disclosure to keep the comparison above the code.
- Folded the written trials and generated test into disclosures so they remain available without dominating the overview.
- Hid the finding selector for a single finding and the argument comparison when neither version changes an argument.
