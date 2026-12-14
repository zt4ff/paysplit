# PaySplit Landing Page

## Reference

- Source: user-provided Figma SVG, canvas `1440 × 903`.
- The SVG has vector text and layout plus three embedded PNG layers: laptop, dashboard screen, and foreground floor texture.
- Main colors: `#121212`, `#33A7F5`, `#B3B3B3`, `#FAF9F6`.

## Implementation

The landing page is responsive HTML styled primarily with Tailwind CSS. The SVG is used as a visual specification; the laptop, dashboard preview, and floor texture are extracted as separate assets. Text and navigation are live page elements. The laptop composition is positioned over the desktop hero and shifts below the copy on narrow screens.

Links and buttons use straightforward Tailwind color, shadow, and arrow hover transitions, with visible keyboard focus styles.
