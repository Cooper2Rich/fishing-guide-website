export const workspaceStyles = String.raw`/* Protected workspace uses readable native forms and bounded record cards. */
.calendar-times{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:18px}.calendar-times input,.calendar-times select{width:100%;min-width:0}.workspace input,.workspace select{max-width:100%}.workspace form>.button{margin:8px 8px 8px 0}@media(max-width:540px){.calendar-times{grid-template-columns:minmax(0,1fr)}}
.workspace{padding-block:45px 75px;overflow-wrap:anywhere}.workspace h1{font-size:clamp(32px,5vw,56px);margin:15px 0 25px}.workspace h2{font-size:25px;margin:28px 0 16px}.workspace h3{font-size:19px;margin-bottom:12px}.workspace p{margin-block:13px;line-height:1.7}.workspace-session{display:flex;flex-wrap:wrap;gap:16px;align-items:center;margin-block:25px}.workspace a{text-decoration:underline;text-underline-offset:4px}.workspace-notice{padding:18px;margin-top:40px;background:var(--soft);border:1px solid var(--line);border-radius:10px;font-size:14px}.workspace-filter{display:grid;grid-template-columns:2fr 1fr 1fr;gap:18px;align-items:end;margin-block:30px}.workspace-filter button{justify-self:start}.workspace-list article,.workspace-quote{border:1px solid var(--line);padding:22px;margin-block:18px;border-radius:8px}.workspace-list h2{margin-top:10px;font-size:23px}.workspace-copy{white-space:pre-wrap}.workspace-details{display:grid;grid-template-columns:150px minmax(0,1fr);gap:14px}.workspace-details dt{font-weight:600}.workspace-details dd{margin:0}.workspace-snapshot{white-space:pre-wrap;overflow-wrap:anywhere;background:var(--soft);padding:18px;font-size:13px;line-height:1.7}.workspace-error{border:2px solid #8d3f31;padding:18px;margin-block:25px}.workspace .field{margin-bottom:18px}.workspace textarea{width:100%}.workspace-session{border-top:1px solid var(--line);padding-top:24px}.workspace details summary{cursor:pointer;text-decoration:underline}.workspace button{cursor:pointer}.workspace a:focus-visible,.workspace button:focus-visible,.workspace summary:focus-visible{outline:3px solid #437126;outline-offset:4px}@media(max-width:800px){.workspace-filter{grid-template-columns:1fr 1fr}.workspace-filter>.field:first-child{grid-column:1/-1}}@media(max-width:540px){.workspace-filter{grid-template-columns:1fr}.workspace-details{grid-template-columns:1fr;gap:6px}.workspace-details dd{margin-bottom:13px}.workspace-list article{padding:16px}.workspace-snapshot{padding:12px;font-size:12px}.workspace h2{font-size:23px}}
.testimonial-preview{margin:24px 0;max-width:700px}.testimonial-preview img{display:block;max-width:100%;max-height:400px;object-fit:contain}.testimonial-preview figcaption{padding:12px 0}.field input[type=file]{max-width:100%;font-size:14px}.field input[type=checkbox]{width:auto;min-width:20px;min-height:20px}.field label{overflow-wrap:anywhere}details p{overflow-wrap:anywhere}
.workspace-shell{display:grid;grid-template-columns:260px minmax(0,1fr);min-height:100dvh;background:#fff;color:#191d15;padding:0}
.workspace-main{min-width:0;padding:clamp(20px,4vw,56px);max-width:1100px}
.workspace-main h1{margin-top:0}.workspace-back{display:none}
.workspace-sidebar{position:sticky;top:0;max-height:100dvh;overflow:auto;align-self:start;min-height:100dvh;padding:20px 14px;background:var(--brand-night,#10120f);color:#f3f5f0;color-scheme:dark}
.workspace-sidebar a,.workspace-sidebar summary,.workspace-sidebar button{display:flex;align-items:center;gap:9px;min-height:44px;padding:8px 12px;border-radius:7px;color:inherit;font:inherit;text-align:left;text-decoration:none !important;overflow-wrap:anywhere}
.workspace-sidebar a,.workspace-sidebar button{margin-left:8px}.workspace-sidebar summary{display:list-item;align-content:center;font-weight:700;cursor:pointer}.workspace-sidebar a:hover,.workspace-sidebar summary:hover,.workspace-sidebar button:hover{background:#282f20;color:#fff}
.workspace-sidebar button{border:0;background:none}.workspace-account{padding-bottom:10px}.workspace-sidebar .workspace-identity{border-top:1px solid #464f3c;margin:18px 0 0;padding:16px 12px;color:#d1d8ca}
.workspace-group{padding:4px 0;border-top:1px solid #464f3c}.workspace-sidebar a[aria-current]{background:#c8ff00;color:#13180d;font-weight:750}
.workspace-group details[open]+.workspace-collapsed-current{display:none}
.workspace-sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.workspace-count{border:1px solid currentColor;border-radius:999px;padding:1px 7px;font-size:.85em;margin-left:auto}
.workspace-sidebar kbd{font-size:.75em;margin-left:auto}.workspace-sidebar .workspace-group p{padding-inline:12px}
.workspace-tabs{display:flex;gap:8px;flex-wrap:wrap;border-bottom:1px solid var(--line);padding-bottom:8px;margin:12px 0 24px}
.workspace-tabs a{padding:8px 12px;border-radius:6px;color:inherit}.workspace-tabs a[aria-current]{background:#e9efdd;font-weight:750}
.workspace-requests{list-style:none;padding:0}.workspace-requests>li{border-bottom:1px solid var(--line)}
.workspace .workspace-request{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr) minmax(0,1.6fr);gap:6px 14px;padding:12px 8px;text-decoration:none;color:inherit}
.workspace-request:hover{background:#f5f7ee}.workspace-request strong{text-decoration:underline}.workspace-request span{font-size:.875rem}
#workspace-jump{width:min(540px,calc(100% - 32px));max-height:85dvh;padding:20px;border:1px solid var(--line);border-radius:12px;color:inherit;background:#fff}
#workspace-jump::backdrop{background:#1119}#workspace-jump input{width:100%;margin-block:10px}#workspace-jump form[method=dialog]{float:right}
#workspace-jump ul{padding-left:20px}#workspace-jump li{margin-block:8px}
.workspace-actions{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:10px}
.workspace-month{width:100%;table-layout:fixed;border-collapse:collapse;font-size:.875rem}
.workspace-month :is(th,td){padding:6px;border:1px solid var(--line);text-align:left;vertical-align:top}.workspace-month td{height:66px}
.workspace-month td[aria-current]{background:#f0f4e7}.workspace-calendar-mark{display:flex;gap:4px;align-items:flex-start;margin-top:4px;color:inherit}
.workspace-calendar-mark>span:first-child{border:1px solid currentColor;border-radius:4px;min-width:1.5em;text-align:center;font-weight:700}
.workspace-calendar-list{padding-left:20px}.workspace-calendar-list li{padding-block:8px;border-bottom:1px solid var(--line)}
.workspace-testimonials{padding:0;list-style:none}.workspace-testimonials li{display:flex;gap:16px;padding:16px 0;border-bottom:1px solid var(--line)}.workspace-testimonials img{width:96px;height:72px;object-fit:cover;border-radius:6px}
[data-lake-picker]{margin:18px 0}[data-lake-option]:not([hidden]){display:block;padding:5px}[data-chosen-lakes] button{padding:4px 8px;margin:3px}
.workspace :is(a,button,summary,input,select,textarea):focus-visible{outline:3px solid #3e6826;outline-offset:3px}.workspace .workspace-sidebar :focus-visible{outline:3px solid #c8ff00;outline-offset:2px}
@media(max-width:720px){
.workspace-shell{display:block}.workspace-sidebar{display:none;position:static;max-height:none}.workspace-home .workspace-sidebar{display:block}.workspace-home .workspace-main{display:none}.workspace-back{display:inline-block;margin-bottom:20px}.workspace-main{padding:20px 16px}
.workspace .workspace-request{grid-template-columns:repeat(2,minmax(0,1fr))}.workspace-request-note{grid-column:1/-1}
.workspace-calendar-name{display:none}.workspace-month :is(th,td){padding:3px}.workspace-calendar-mark{text-decoration:none!important}
}
`;
