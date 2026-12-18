# BlackBean interface design

Use the current desktop and mobile interface as the visual reference. BlackBean uses quiet neutral surfaces, rounded controls, and compact lists with a consistent rhythm. A dialog should read as one surface: its header, controls, results, and footer share the same visual language.

## Color, type, and shape

- Use the current surface's light and dark theme roles for backgrounds, text, borders, and interaction states. Use muted text for metadata and hints; give the primary action the strongest contrast. Use separators to mark a real group boundary.
- Inherit the configured UI font. Match the type hierarchy of the nearest current screen: title, row label, then secondary information.
- Match corners by role. Dialogs, fields, and rows use the radii of their current counterparts. Selected-model labels are fully rounded pills; keep them visually distinct from buttons.

## Spacing and lists

- Align the title, search field, results area, and footer to a common content column. Give comparable rows the same height and inset; align their labels and trailing icons. Use the same gaps between equivalent groups. The footer's keyboard hints, subscription information, and usage actions follow the same column and spacing as the list above.
- Use the current model picker as the desktop reference for model and provider dialogs. Its card has a 20 px inset, its search field is 41 px high, and its provider rows are 46 px high with a 12 px inline inset. These are reference measurements for that family of dialogs; use the matching surface for other layouts.
- In Get Models, cap the list height and scroll the results continuously in place. Keep search and the footer reachable in short windows. Put selected-model pills immediately below the search field, where they remain visible when a search hides the selected rows.

## Reference surfaces

| When changing | Compare with |
| --- | --- |
| Model selection, provider lists, or model discovery dialogs | The current [model picker](packages/app/src/providers/models/select-dialog.css): card, search, row and action spacing |
| Settings, including provider forms | The [desktop settings surface](packages/app/src/settings/desktop.css): typography, neutral colors, and control styling |
| Conversation sidebar and composer | The [conversation shell](packages/app/src/shell/conversations.css): sidebar density, input surfaces, and light/dark colors |

## Visual review

Open the changed flow from its normal entry point and compare the whole surface with the closest reference, including the footer. Check light and dark themes, row and icon alignment, and the spacing before and after each group. In a short or narrow window, check that the list scrolls and the main action stays reachable; for interactive changes, also check visible keyboard focus and touch where supported. Use the recording required by [AGENTS.md](AGENTS.md#ui-change-recordings) to show the changed flow.
