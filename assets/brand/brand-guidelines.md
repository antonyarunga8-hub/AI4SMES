# AI4SMEs brand guidelines

![All versions of the logo](logo-preview.jpg)

## The idea

The outline is Africa, where the company comes from. The circuit lines stand for connected business tools. "Ai4" breaks through the outline: from Africa, for businesses anywhere. Green stands for growth, gold for value. The mark is redrawn from the design that the owner supplied.

The name is always written **AI4SMEs**, with a small "s" at the end. "Ai4" appears only inside the symbol.

## Which file to use

| Use | File |
|---|---|
| Logo on a light background | `logo-light.svg`, or `.png` with a transparent background |
| Logo on a dark background | `logo-dark.svg`, or `.png` with a transparent background |
| Cover page or start screen, with the line "Building Business OS" | `logo-stacked-light.svg`, `logo-stacked-dark.svg` |
| Symbol alone, where the name is already nearby | `logo-symbol-light`, `logo-symbol-dark`, as `.svg` and `.png` |
| One colour: stamps, engraving, fax, one-colour print | `logo-monochrome.svg`. It takes the text colour of the page, otherwise black |
| App icon | `app-icon.svg` with round corners, `app-icon.png` (1024 × 1024) without them for app stores |
| Browser tab | `favicon.svg`, `favicon.ico` (16, 32 and 48 pixels) |
| Profile picture | `social-profile.png` (800 × 800). It also fits in a circle |

The SVG files are the masters and need no font. To change the logo, edit the shapes in `make.mjs` and run `node assets/brand/make.mjs`. It writes every file here and the icons of both apps, so never edit one copy by hand.

## Size and space

- Keep a free space around the logo as wide as the "4" in the symbol.
- **Logo with the name**: at least 140 pixels or 35 mm wide.
- **Symbol with circuits**: at least 64 pixels or 15 mm wide.
- **App icon**: 32 to 64 pixels and up. It leaves out the circuits and Madagascar, which would blur.
- **Browser tab icon**: 16 to 32 pixels. It shows only "Ai4".

## Colours

| Name | On dark | On light | Use |
|---|---|---|---|
| Green | `#10B981` to `#14C98C` | `#047857` to `#059669` | Outline in the west, "Ai", main buttons |
| Gold | `#F5B52E` to `#F8C74A` | `#B7791F` to `#C98A12` | Outline in the east, "4", small accents |
| Night | `#0A0E17` | `#0A0E17` | Dark backgrounds, and the name on light ones |
| White | `#FFFFFF` | `#FFFFFF` | The name on dark backgrounds, light backgrounds |
| Slate | `#B6C2D1` | `#475569` | Small text |

Gold on white is too pale for text. Use Night or Slate for words. A colour never carries a meaning alone: add a word or an icon.

## Type and icons

- The demo uses **Plus Jakarta Sans**. The app uses the font of the device, because it loads nothing from other websites.
- The letters in the logo are drawn shapes. Do not type the name next to the symbol to rebuild the logo in a document: use the file.
- Icons come from **Lucide**, with an even line and no fill.

## Backgrounds

Use plain white or very light grey with the light version, and Night or another very dark colour with the dark version. On photos or in-between colours, use the app icon, which brings its own background.

## Please don't

- stretch, tilt or crop the logo, or add shadows, frames or effects
- change its colours or swap the two versions
- use the symbol with circuits at small sizes
- write "Ai4SMEs", "AI4SMES" or "AI4 SMEs" in text
- put the logo on a customer's invoices, quotes, orders or website. Those carry the brand of their own business
- use it to suggest a partnership or a certificate that does not exist

## Where it appears

| Place | Version |
|---|---|
| Website, app, login | App icon with the name as text beside it |
| Browser tab, phone home screen | `favicon.*`, `apple-touch-icon.png`, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png` |
| Links shared in chats and social networks | `apps/web/public/social-card.jpg` (1200 × 630) |
| README and documents | Stacked or horizontal logo, in the version that fits the background |
| Android and iOS, once the apps exist | `app-icon.png`. Android: the outer 20 % may be cut off, so start from `icon-maskable-512.png`. iOS: no transparent parts and no round corners of your own. Start screen: the symbol in the middle on Night |
| Emails | None. The app's emails are plain text |

A check for similar registered trademarks has not been made. Ask a specialist before registering the logo.
