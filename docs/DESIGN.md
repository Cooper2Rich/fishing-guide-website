# Modern demo redesign

The editable product/design brief for the live website is now [WEBSITE-DESIGN-PRD.md](WEBSITE-DESIGN-PRD.md). It captures the complete current experience and open content decisions without choosing implementation languages.

Public narration uses Tyson’s first-person voice: “I,” “me,” and “my.” The business name remains intact, client quotations retain their own perspective, and customer acknowledgment labels stay written from the customer’s viewpoint. Testimonials now have one photo and a short caption/transcript, editable in the private guide workspace. Two explicitly labeled representative-photo entries demonstrate scrolling until real client stories are supplied.

The latest user feedback replaces the earlier no-CSS constraint. The requested direction is a modern, Vercel-inspired interface with clean visual hierarchy, clear navigation, and seamless transitions. The implementation keeps the existing Java server and booking validation and rebuilds the presentation in plain HTML, local CSS, and JavaScript.

## Design decisions

- Large, tightly spaced Geist headlines, the supplied logo’s black/white/lime palette, generous whitespace, fine borders, and consistent controls.
- A compact sticky header with direct Home, Lakes, About, Client Testimonials, Book a Trip, Merch, and FAQ tabs. Narrow screens retain visible, horizontally scrollable tabs.
- An editorial homepage: introduction, actual lake photographs, Texas destinations, trip types, guide story, and booking entry point.
- Booking follows a visible sequence: choose an experience, supply details, review policies. Selecting a package updates its state and a live summary while retaining typed contact details. Desktop summary stays in view; phone layout adapts to one column.
- Native scrolling galleries replace iframes. Complete image/caption groups scroll together. Playback, focus/hover pause, manual controls, and reduced motion remain supported.
- Native cross-document view transitions provide a short fade where supported. Hover and menu transitions remain restrained. Reduced motion disables animation and automatic playback by default.
- No invented credentials, star ratings, client counts, or endorsements. Rates and destinations were supplied by the client. The guide story and real client testimonials remain pending; labeled placeholders demonstrate the testimonial gallery. All current website photographs are sourced real photography or uploaded by the guide.

The reference direction was the user's description and the [Vercel website](https://vercel.com/). The layout and fishing identity are original to this demo.

## Client logo and brand voice

The client supplied the official Tyson Rich Outdoors logo as a 600 × 400 PNG. Its original bytes are preserved in `assets/tyson-rich-outdoors-logo.png` (SHA-256 `c6d75d6f39ea161e54d451d49ad02166265cbcd00a7ceb5201fcac5af06c9a0d`). It is displayed intact in the header and footer on black, without AI editing, cropping, or a replacement wordmark.

“Cast. Hook. Remember.” leads the homepage. Supporting copy centers good casts, shared time, and memories on the water. The layout stays modern and spacious, with lime reserved for primary actions and small accents. The phone number supplied in the logo, (903) 286-3878, replaces the contact placeholder and has a click-to-call footer link. The contact display and URI remain in the content catalog.

`assets/brand.css` contains the brand presentation layered over the shared layout styles. Dark navigation, mobile menus, and footer retain readable text, keyboard focus, and the existing reduced-motion behavior. Photo attribution remains in the footer.

## Local font

Geist Variable is served from `src/main/resources/assets/geist.woff2`. The accompanying `geist-license.txt` preserves its SIL Open Font License, downloaded from the official [vercel/geist-font repository](https://github.com/vercel/geist-font). The site makes no remote font request at runtime.

## Current real photography

The user requested real online photographs and explicitly excluded AI-generated images. The three destination photos are real photographs of the named Texas lakes; capture dates are recorded where their sources supply them. For Other East Texas Waters, the user approved a real representative family-on-a-boat photograph whose source does not identify the lake. That context stays in the footer; the card has no representative-photo or unspecified-location note below it and does not present the people as Tyson’s clients.

| Asset | Photographer | Source and reuse terms | Provenance |
| --- | --- | --- | --- |
| `assets/lake-athens.jpg` | Nicolas Henderson | [Flickr source](https://www.flickr.com/photos/texasbackroads/8534467047/), [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) | Captured November 3, 2012; uploaded March 6, 2013. |
| `assets/purtis-creek.jpg` | badkarmatx007 | [Commons/Panoramio source](https://commons.wikimedia.org/wiki/File:Purtis_Creek_State_Park_-_panoramio.jpg), [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) | July 16, 2011; archived source, HTC camera metadata and Purtis Creek coordinates. |
| `assets/cedar-creek.jpg` | Brent Eckley / Quickpics.net | [11449-39](https://www.flickr.com/photos/96831183@N08/49588586992/), [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) permits commercial use with attribution | February 26, 2020; original EXIF DJI FC6310. Source caption identifies a Gun Barrel City waterfront address; the adjoining property record confirms Cedar Creek Lake. Daytime view with substantial water and no guardrail, original 2300 × 1292 JPEG. |
| `assets/family-fishing.jpg` | Water Sports Foundation photo library; individual photographer not specified | [Family Fishing from a Boat](https://www.watersportsfoundation.com/media/photos-family-fishing-on-a-boat/), expressly free-to-use/royalty-free for outdoor adventure promotions and family recreational content | `BX7O8523.jpg`; EXIF January 24, 2017, Canon EOS-1D X. Added to the provider’s library in September 2024. Lake not identified. |

No generation, generative fill, or retouching was used. Source image files are retained at their downloaded sizes and cropped only by responsive display containers. Author/source and license links appear only in the expandable Photo credits section at the bottom of each page. `/photo-credits` shows the photo collection with the same footer attribution. Photo rights are separate from the rest of the application. No photographer or pictured person is presented as endorsing the business.

`src/main/resources/photo-sources.json` records source URLs, licenses, retrieval date, evidence, and SHA-256 checksums. Source bytes are local; runtime pages require no external image requests. The former generated PNG files were removed from both source assets and the packaged classpath.

The former Cedar Creek Ranch image has been removed from source assets and the packaged classpath. The current Cedar Creek image’s CC BY 2.0 license permits commercial reuse without contacting the photographer, provided its attribution and license conditions are maintained. The footer retains its supplied title, author, source link, license link, and responsive-crop indication. Original source bytes remain unmodified; no AI generation or retouching was used.

## Retired generated imagery — historical record only

The initial redesign used two images made with the built-in image generation tool. They have now been removed from the website and build. The prompts below are retained only as a record of the earlier iteration.

- `src/main/resources/assets/willow-scene.png`: first-light lake hero, also used for the Willow sample destination and illustrative stories.
- `src/main/resources/assets/cedar-scene.png`: wooded lake scene used for the Cedar sample destination and illustrative stories.

### Exact hero prompt

> Use case: photorealistic-natural. Asset type: premium fishing guide website hero photograph, wide 16:9 composition. Create an editorial landscape photograph of an unnamed inland American lake at first light. View just above water level, tranquil deep blue-green water with delicate ripples, forested banks sweeping in from left and right, distant soft hills and thin natural fog, soft warm morning sunlight from the upper left, one small realistic fishing boat with two very distant indistinct anglers positioned in the right third. Sophisticated natural muted colors, rich forest greens, champagne sunlight, luminous silver water. Photographic realism with fine natural textures, calm and spacious, tasteful adventure magazine art direction. Main horizon near upper third. No recognizable real location, no brand, no text, no watermark, no graphic overlay, no frame. This is illustrative demo imagery, not a real client's trip. High quality wide landscape image.

### Exact Cedar prompt

> Use case: photorealistic-natural. Asset type: landscape photograph for a premium fishing guide website lake card and page. Create a realistic editorial photograph from a boat looking across an unnamed freshwater lake bordered by deep green cedar and pine trees. Small rocky forested point extending into dark clear teal water on the left, soft low mountain ridge in background, subtle atmospheric morning mist, pale luminous overcast sky, delicate texture of ripples in foreground. Wide horizontal 16:9 composition, refined natural outdoor photography with deep forest and slate teal tones, quiet spacious mood, no people, no text, no logo, no watermark. No identifiable actual location. This will be clearly identified on a demo website as illustrative generated imagery.

## Review artifacts

The verification suite captures the desktop homepage, complete homepage, booking page, phone homepage, phone booking, testimonials, and lake page in `target/screenshots/redesign-*.png`. The galleries also have before/after playback captures. Runtime styles, fonts, scripts, images, and data all remain local.
