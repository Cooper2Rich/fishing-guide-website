export const brandStyles = String.raw`/* The client-supplied logo is displayed intact, with its own black background. */
:root {
  --brand-lime: #c8ff00;
  --brand-night: #000;
}

.site-header {
  background: var(--brand-night);
  border-bottom-color: #29311f;
  color: #fff;
}

.header-inner { height: 108px; }
.brand-logo { width: 150px; height: 100px; object-fit: contain; }
.site-header .site-nav > ul > li > a,
.site-header .site-nav [data-menu-button],
.site-header .site-nav [data-menu-label] { color: #d0d6c9; }
.site-header .site-nav > ul > li > a:hover,
.site-header .site-nav [data-menu-button]:hover,
.site-header .site-nav [aria-expanded=true] { background: #1a2113; color: #fff; }
.site-header .site-nav > ul > li:last-child [data-menu-button] {
  background: var(--brand-lime);
  color: #101506;
}
.site-header .demo-badge { color: #acb59f; border-color: #323c26; }
.site-header .mobile-toggle { color: #fff; border-color: #38432c; }
.site-header :focus-visible { outline-color: var(--brand-lime); }

.button-primary {
  color: #111608;
  background: var(--brand-lime);
  border-color: #accf16;
  box-shadow: 0 2px 8px #2531000b;
}
.button-primary:hover { color: #111608; background: #b8ea00; }
.status-dot { background: #94b800; box-shadow: 0 0 0 4px #c8ff0026; }
.home-hero h1 span {
  color: var(--ink);
  background: linear-gradient(transparent 84%, var(--brand-lime) 84%, var(--brand-lime) 96%, transparent 96%);
}
.cta-band { background: radial-gradient(ellipse at center, #f3f8e5, transparent 67%); }
.trip-option-dark { background: #11170e; border-color: #28321f; }

.site-footer { background: var(--brand-night); border-color: #26311a; }
.footer-brand { width: 220px; max-width: 100%; }
.footer-brand img { width: 220px; height: auto; }
.site-footer .footer-top h2 { color: #f0f4e9; }
.site-footer .footer-top > div > p,
.site-footer .footer-top > div > a:not(.footer-brand) { color: #a6b19b; }
.site-footer .footer-top > div > .footer-tagline {
  color: var(--brand-lime);
  font-size: 11px;
  font-weight: 550;
  letter-spacing: .08em;
  max-width: none;
}
.site-footer .footer-top > div > .footer-phone { color: #fff; font-size: 15px; }
.site-footer .footer-top a:hover,
.site-footer .footer-photo-credits a:hover { color: var(--brand-lime); }
.site-footer .footer-bottom,
.site-footer .footer-photo-credits { border-color: #29321f; }
.site-footer .footer-photo-credits,
.site-footer .footer-photo-credits > p,
.site-footer .footer-bottom p { color: #9ca88f; }
.site-footer .footer-photo-credits summary { color: #edf2e6; }
.site-footer :focus-visible { outline-color: var(--brand-lime); }

@media (max-width: 800px) {
  .header-inner { height: 92px; }
  .brand-logo { width: 126px; height: 84px; }
  .js .menu-open .site-nav {
    top: 91px;
    background: var(--brand-night);
    border-bottom-color: #303d22;
    max-height: calc(100dvh - 92px);
  }
  .site-header .site-nav [data-submenu] { background: #171e10; }
  .site-header .site-nav [data-submenu] a { color: #d0d8c5; }
  .site-header .site-nav [data-submenu] a:hover,
  .site-header .site-nav [data-submenu] a:focus { color: #fff; background: #28351a; }
  .footer-brand, .footer-brand img { width: 200px; }
}

@media (max-width: 540px) {
  .home-hero h1 { font-size: clamp(44px, 13.5vw, 62px); }
  .home-hero h1 span { background-position: 0 -.04em; }
}

/* Direct navigation tabs stay visible at every screen size. */
.site-header .site-nav { display: block; }
.site-header .site-nav > ul { display: flex; gap: 3px; }
.site-header .site-nav > ul > li > a { border-radius: 0; padding: 15px 12px; border-bottom: 2px solid transparent; }
.site-header .site-nav [aria-current] { color: #fff; border-bottom-color: var(--brand-lime); }
.site-header .site-nav > ul > li > a:hover { background: #151b10; }
.field-help { font-size: 12px; line-height: 1.7; margin-top: 8px; }
.field-help a, .booking-faq-link a, .faq-list a { text-decoration: underline; text-underline-offset: 4px; }
.season-note { margin: -13px 0 28px; font-size: 13px; max-width: 650px; }
.package-season { font-size: 12px; margin-block: 15px 0; color: #667456; }
.seasonal-family { display: grid; grid-template-columns: 1fr 1fr; gap: 65px; align-items: center; margin-bottom: 65px; }
.seasonal-family h2 { margin: 18px 0 24px; }
.seasonal-family > div > p:not(.eyebrow) { font-size: 14px; margin-top: 18px; }
.seasonal-options { display: grid; grid-template-columns: 1fr 1fr; gap: 25px; }
.seasonal-trip-card { display: flex; flex-direction: column; align-items: flex-start; padding: 38px; border: 1px solid var(--line); border-radius: 14px; background: var(--soft); }
.seasonal-trip-card h2 { font-size: 36px; margin-top: 18px; }
.seasonal-trip-card .seasonal-waters { color: var(--ink); font-size: 14px; font-weight: 500; margin: 19px 0; }
.seasonal-trip-card > p:not(.eyebrow):not(.seasonal-waters) { font-size: 14px; line-height: 1.85; }
.seasonal-prices { display: flex; flex-wrap: wrap; gap: 22px 40px; margin: auto 0 28px; padding-top: 30px; }
.seasonal-prices strong { display: block; font-size: 25px; font-weight: 500; color: var(--ink); letter-spacing: -.04em; }
.seasonal-prices span { display: block; font-size: 12px; margin-top: 5px; }
.seasonal-trip-card .button { font-size: 12px; gap: 12px; }
.seasonal-trip-dark { background: #11170e; color: #fff; border-color: #28321f; }
.seasonal-trip-dark > p, .seasonal-trip-dark .seasonal-prices p { color: #b6c2b0; }
.seasonal-trip-dark .seasonal-waters { color: var(--brand-lime); }
.seasonal-trip-dark .seasonal-prices strong { color: #fff; }
.seasonal-footnote { padding-block: 25px 80px; }
.seasonal-footnote > p { font-size: 12px; margin-bottom: 12px; }
.package-grid:has(> :nth-child(3)) > :last-child { grid-column: 1 / -1; }
.booking-contact { margin-top: 28px; }
.merch-placeholder { padding-bottom: 90px; }
.merch-placeholder .guide-empty { margin-top: 0; }
.cta-band .booking-invitation { font-size: 14px; margin: -8px 0 26px; }
.destination-index, .trip-index, .about-index { padding-bottom: 100px; }
.index-card-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 22px; }
.index-card { display: flex; flex-direction: column; gap: 20px; padding: 30px; border: 1px solid var(--line); border-radius: 12px; transition: background .2s, transform .2s; }
.index-card:hover { background: var(--soft); transform: translateY(-3px); }
.index-card h2 { font-size: 30px; }
.index-card > p:not(.eyebrow) { font-size: 13px; }
.index-card > span { margin-top: auto; padding-top: 15px; font-size: 12px; }
.other-water-banner { display: flex; align-items: center; justify-content: space-between; gap: 30px; margin-top: 45px; border-block: 1px solid var(--line); padding-block: 30px; }
.other-water-banner h3 { font-size: 23px; }
.other-water-banner p { font-size: 13px; margin-top: 12px; }
.other-water-banner .text-link { flex-shrink: 0; }
.booking-faq-link { font-size: 13px; margin-top: 25px; }
.water-request-layout { display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(0, .8fr); align-items: start; gap: 65px; margin-bottom: 100px; }
.water-request-card { border: 1px solid var(--line); border-radius: 14px; padding: 36px; }
.water-request-card h2 { font-size: 38px; margin-top: 14px; }
.request-intro { font-size: 14px; margin-top: 20px; }
.water-request-card form { margin-top: 28px; }
.request-next { padding: 30px 0; }
.request-next ol { margin: 25px 0; padding: 0; list-style: none; display: grid; gap: 26px; }
.request-next li { display: flex; gap: 18px; }
.request-next li > span { color: #758268; font-size: 11px; padding-top: 4px; }
.request-next h3 { font-size: 19px; letter-spacing: -.025em; }
.request-next li p { font-size: 13px; margin-top: 8px; }
.request-next .text-link { font-size: 12px; }
.faq-layout { display: grid; grid-template-columns: minmax(0, .8fr) minmax(0, 1.5fr); gap: 90px; margin-bottom: 110px; }
.faq-intro h2 { font-size: 32px; }
.faq-intro > p { font-size: 14px; margin: 22px 0; }
.faq-intro .text-link { display: flex; width: fit-content; margin-top: 14px; }
.faq-list details { border-top: 1px solid var(--line); padding: 24px 0; }
.faq-list details:last-child { border-bottom: 1px solid var(--line); }
.faq-list summary { display: flex; align-items: center; justify-content: space-between; gap: 24px; list-style: none; cursor: pointer; font-size: 17px; font-weight: 500; line-height: 1.5; }
.faq-list summary::-webkit-details-marker { display: none; }
.faq-list summary::after { content: '+'; font-size: 22px; font-weight: 350; color: #78816e; }
.faq-list details[open] > summary::after { content: '−'; }
.faq-list details > p { font-size: 14px; line-height: 1.85; margin-top: 18px; }
.faq-list summary:focus-visible { outline: 2px solid var(--green); outline-offset: 8px; }

@media (max-width: 1100px) {
  .site-header .header-inner { height: auto; display: grid; grid-template-columns: 1fr auto; gap: 0 20px; padding-block: 4px 9px; }
  .site-header .brand-logo { width: 120px; height: 80px; }
  .site-header .demo-badge { justify-self: end; }
  .site-header .site-nav { grid-column: 1 / -1; grid-row: 2; margin: 0; min-width: 0; width: 100%; }
  .site-header .site-nav > ul { overflow-x: auto; scrollbar-width: thin; scrollbar-color: #344320 transparent; }
  .site-header .site-nav > ul > li { flex-shrink: 0; }
  .site-header .site-nav > ul > li > a { width: auto; min-height: 44px; padding: 12px; font-size: 12px; }
  html { scroll-padding-top: 165px; }
  .water-request-layout { gap: 30px; }
  .water-request-card { padding: 28px; }
  .index-card { padding: 24px; }
}
@media (max-width: 800px) {
  .seasonal-family, .seasonal-options { grid-template-columns: 1fr; gap: 30px; }
  .seasonal-family { margin-bottom: 40px; }  .seasonal-trip-card { padding: 30px; }
  .seasonal-trip-card h2 { font-size: 34px; }
  .water-request-layout, .faq-layout { grid-template-columns: 1fr; gap: 35px; }
  .water-request-aside { display: grid; grid-template-columns: .9fr 1.1fr; gap: 28px; }  .request-next { padding: 0; }
  .index-card-grid { grid-template-columns: 1fr; }
  .index-card { padding: 28px; }  .other-water-banner { display: block; }
  .other-water-banner .text-link { margin-top: 18px; }
  .destination-index, .trip-index, .about-index { padding-bottom: 65px; }
  .faq-layout, .water-request-layout { margin-bottom: 70px; }
}
@media (max-width: 540px) {
  .site-header .site-nav { width: calc(100% + 20px); }
  .site-header .site-nav > ul { padding-right: 20px; }
  .site-header .site-nav > ul > li > a { padding-inline: 11px; }
  .water-request-card { padding: 24px 20px; }
  .water-request-card h2 { font-size: 32px; }
  .water-request-aside { grid-template-columns: 1fr; }  .faq-list summary { font-size: 16px; }
  .booking-contact { align-items: stretch; flex-direction: column; }
  .season-note { margin-top: -8px; }
}

/* First view shared by the homepage and inner pages: copy on the left, a modest photo on the right. */
.home-hero, .page-split { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.1fr); gap: 0 64px; align-items: center; text-align: left; }
.home-hero { padding-top: 56px; }
.page-heading { padding-top: 56px; padding-bottom: 36px; }
.page-heading.page-split, .shop-heading.page-split { max-width: none; padding-block: 56px 40px; }
.home-hero .hero-eyebrow { justify-content: flex-start; margin-bottom: 20px; }
.page-split .hero-copy > .eyebrow { display: flex; flex-wrap: wrap; gap: 11px; align-items: center; margin-bottom: 20px; }
.page-split .hero-copy > .eyebrow::before { content: ''; flex: none; width: 6px; height: 6px; border-radius: 50%; background: #94b800; box-shadow: 0 0 0 4px #c8ff0026; }
.page-split .breadcrumb { margin-bottom: 20px; }
.home-hero h1, .page-heading h1, .shop-heading.page-split h1 { font-size: clamp(48px, 4.7vw, 68px); line-height: 1.02; letter-spacing: -.055em; margin-block: 0; }
.home-hero .hero-description, .page-heading .page-description, .shop-heading.page-split .hero-copy > p:last-child { font-size: 15px; line-height: 1.7; max-width: 460px; margin: 22px 0 0; }
.hero-copy .button-row { margin-top: 28px; }
.hero-copy .button { gap: 14px; }
.home-hero .hero-landscape, .page-split .hero-landscape { margin-top: 0; border-radius: 12px; }
.hero-landscape > img { height: auto; aspect-ratio: 1.85; object-position: 50% 0; }
.hero-landscape figcaption { left: 20px; right: 20px; bottom: 18px; }
.hero-landscape .image-caption { font-size: 12px; }
.page-split .lake-gallery { min-width: 0; }
.page-split .lake-gallery [data-gallery], .page-split .lake-gallery [data-gallery-viewport], .page-split .lake-gallery [data-slide] { border: 0; border-radius: 0; background: none; }
.page-split .lake-gallery [data-slide] > img, .page-split .public-lake-photo img { height: auto; aspect-ratio: 1.85; border-radius: 12px; object-position: 50% 0; }
.page-split .lake-gallery [data-slide] > figcaption, .page-split .public-lake-photo figcaption { padding: 10px 0 0; }
.lake-card .lake-card-image { aspect-ratio: 1.85; }
.seasonal-family { align-items: start; }
.hero-services { grid-column: 1 / -1; display: grid; grid-template-columns: repeat(3, 1fr); margin-top: 40px; border-block: 1px solid var(--line); }
.hero-services a { display: flex; align-items: baseline; justify-content: space-between; gap: 16px; padding: 22px 28px; border-right: 1px solid var(--line); transition: background .2s; }
.hero-services a:first-child { padding-left: 0; }
.hero-services a:last-child { border-right: 0; padding-right: 0; }
.hero-services a:hover { background: var(--soft); }
.hero-services strong { font-size: 15px; font-weight: 550; color: var(--ink); letter-spacing: -.02em; }
.hero-services span { font-size: 12px; color: var(--muted); text-align: right; }

@media (min-width: 801px) {
  .testimonial-gallery [data-slide], .testimonial-gallery [data-slide] > img { min-height: 360px; }
}
@media (max-width: 1100px) {
  .home-hero, .page-split { gap: 0 40px; }
  .home-hero { padding-top: 44px; }
  .page-heading.page-split, .shop-heading.page-split { padding-top: 44px; }
  .hero-services a { display: block; padding: 18px 20px; }
  .hero-services span { display: block; margin-top: 5px; text-align: left; }
}
@media (max-width: 800px) {
  .home-hero, .page-split { grid-template-columns: minmax(0, 1fr); }
  .home-hero { padding-top: 36px; }
  .page-heading.page-split, .shop-heading.page-split { padding-top: 36px; }
  .home-hero h1, .page-heading h1, .shop-heading.page-split h1 { font-size: clamp(44px, 11vw, 62px); }
  .home-hero .hero-description, .page-heading .page-description, .shop-heading.page-split .hero-copy > p:last-child { max-width: none; font-size: 14px; }
  .home-hero .hero-landscape, .page-split .hero-landscape, .page-split .lake-gallery { margin-top: 32px; border-radius: 9px; }
  .hero-services { grid-template-columns: minmax(0, 1fr); margin-top: 24px; }
  .hero-services a, .hero-services a:first-child, .hero-services a:last-child { display: flex; padding: 16px 0; border-right: 0; border-bottom: 1px solid var(--line); }
  .hero-services a:last-child { border-bottom: 0; }
  .hero-services span { margin-top: 0; text-align: right; }
}
`;
