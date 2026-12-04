export const ownerInvoicePanelStyles=`
@font-face{font-family:Apex Mono;src:url(/site/jetbrains-mono.woff2) format(woff2);font-weight:100 800;font-display:swap}
.owner-invoice-workflow{
--raven:#120709;--powder:#bfe3f4;--coral:#fd6e6e;--paper:#f2f8fc;--hair:#d4e1eb;--muted:#5b5156;--control:#82797d;
box-sizing:border-box;
overflow-wrap:anywhere;
*,*::before,*::after{box-sizing:border-box}
[hidden]{display:none!important}
h1,h2,h3,p{margin:0}
.section-heading{display:flex;align-items:center;justify-content:space-between;gap:8px 16px;flex-wrap:wrap}
h2{font-size:22px;line-height:1.2;font-weight:850;letter-spacing:-.024em}
h3{font-size:16px;line-height:1.3;font-weight:800}
p+p{margin-top:8px}
.invoice-card{padding:clamp(14px,2.5vw,24px);margin-top:14px;border:1px solid var(--hair);border-radius:16px;background:white;min-width:0}
.invoice-card>p,.invoice-card>form,.invoice-card>details{margin-top:12px}
.invoice-card summary{cursor:pointer;font-weight:700;min-height:44px;padding-block:10px}
.invoice-chip{display:inline-flex;align-items:center;padding:4px 9px;border-radius:7px;font-size:13px;line-height:1.2;font-weight:700}
.invoice-message{padding:11px 14px;border-radius:10px;margin:12px 0}
.info{background:#ddeff9;color:#14465f}
.neutral{background:#ede9eb;color:#4b4147}
.warn{background:#fff0d1;color:#734700}
.danger{background:#fbe8eb;color:#8f1d2b}
.ok{background:#e4f3e8;color:#1d6b3b}
.muted,#approve-reason{font-size:14px;color:var(--muted)}
button,.action,.secondary,.quiet{display:inline-flex;justify-content:center;align-items:center;min-height:44px;min-width:44px;
  padding:8px 14px;border:1px solid transparent;border-radius:10px;font:inherit;font-size:14px;line-height:1.3;font-weight:700;cursor:pointer;text-align:center}
.action{text-decoration:none}
button:disabled{cursor:default;opacity:.64}
.secondary{background:white;border-color:var(--control);color:var(--raven);text-decoration:none}
.secondary:hover{background:var(--paper)}
.quiet{padding-inline:4px;background:none;color:var(--raven);text-decoration:underline;text-decoration-color:var(--coral);
  text-underline-offset:5px;text-align:left;justify-content:flex-start}
form>button{margin-top:14px}
button[type=submit],a.action{background:var(--raven);color:white}
button[type=submit]:hover,a.action:hover{background:#39252e}
label.field{display:block;font-size:14px;font-weight:700;margin:10px 0 4px}
input:not([type=checkbox],[type=radio],[type=hidden]),textarea{display:block;width:100%;min-width:0;min-height:44px;padding:8px 10px;border:1px solid var(--control);
  border-radius:9px;font:inherit;background:white;color:var(--raven)}
textarea{resize:vertical}
input:focus-visible,textarea:focus-visible,button:focus-visible,a:focus-visible,summary:focus-visible{outline:2px solid var(--raven);outline-offset:3px;box-shadow:none}
input:not([type=checkbox],[type=radio]):focus-visible,textarea:focus-visible{outline:0;box-shadow:inset 0 0 0 .5px var(--raven);border-color:var(--raven)!important}
fieldset{min-width:0;margin:12px 0;padding:10px 14px 14px;border:1px solid var(--hair);border-radius:10px}
legend{font-weight:750}
.check{display:flex;align-items:flex-start;gap:10px;min-height:44px;margin-top:8px;padding:8px 0}
input[type=checkbox],input[type=radio]{accent-color:var(--raven);flex:0 0 20px;width:20px;height:20px;margin:2px 0 0}
.editor-grid{display:grid;grid-template-columns:minmax(0,1fr) 300px;gap:16px 20px;align-items:start;margin-top:16px}
.editor-side{display:grid;gap:12px;position:sticky;top:12px;min-width:0}
.invoice-totals{padding:16px 18px;border-radius:16px;background:var(--raven);color:white;font-size:14px}
.invoice-totals dl{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,auto);gap:6px 8px;margin:0}
.invoice-totals dt{color:#afc2cc}
.invoice-totals dd{margin:0;text-align:right;font-weight:750}
.invoice-totals .final{margin-top:5px;padding-top:8px;border-top:1px solid #435057;color:white;align-self:stretch}
.invoice-totals dd.final{font-size:22px;line-height:1.2;font-weight:900;letter-spacing:-.03em}
.invoice-totals dt.final{font-weight:750}
.invoice-totals .variance{color:var(--powder)}
.invoice-totals .variance.changed{color:var(--coral)}
.calc-evidence{padding:14px 16px;border-radius:14px;background:var(--paper);border:1px solid var(--hair);min-width:0}
.calc-evidence p{color:var(--muted);font-size:13px;margin-top:3px}
.calc-evidence ul{list-style:none;margin:8px 0 0;padding:0;font:500 11.5px/1.5 Apex Mono,monospace}
.calc-evidence li+li{margin-top:6px}
.calc-evidence summary{font-size:13px}
.invoice-row-key,.edit-row{display:grid;grid-template-columns:28px minmax(0,1fr) 68px 92px minmax(64px,auto) 132px;gap:8px;align-items:start}
.invoice-row-key{margin-top:10px;font-size:13px;font-weight:750;color:var(--muted)}
.edit-row{margin:0;padding:10px 0;border:0;border-bottom:1px solid var(--hair);border-radius:0;position:relative}
.edit-row legend,.edit-row label>span:first-child{position:absolute;width:1px;height:1px;clip-path:inset(50%);white-space:nowrap;overflow:hidden}
.edit-row label{display:block;margin:0;min-width:0}
.edit-row input[type=number]{appearance:textfield;font:500 13px Apex Mono,monospace;text-align:right}
.edit-row input::-webkit-inner-spin-button,.edit-row input::-webkit-outer-spin-button{appearance:none;margin:0}
.edit-number{padding-top:13px;font:500 11px Apex Mono,monospace;color:var(--muted)}
.edit-label{min-width:0}
.edit-tag{display:inline-block;margin-top:5px;padding:3px 6px;border-radius:5px;font:650 10px/1.3 Apex Mono,monospace;text-transform:uppercase;letter-spacing:.03em}
.edit-tag.owner{border:1px solid var(--control);color:var(--raven)}
.edit-amount{align-self:start;padding-top:9px;font-weight:750;text-align:right}
.edit-row-actions{display:flex;justify-content:flex-end}
.edit-row-actions button{padding:0;background:none;color:var(--raven)}
.edit-row-actions button:hover:not(:disabled){background:var(--paper)}
.edit-row-actions .delete{color:#8f1d2b}
.edit-row.discount{grid-template-columns:28px minmax(0,1fr) 92px minmax(64px,auto) 132px}
.editor-lines{min-width:0}
.editor-lines>button{margin:10px 0 16px}
.quote-lines{list-style:none;padding:0;margin:0}
.quote-lines li{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 12px;padding:10px 0;border-bottom:1px solid var(--hair)}
.quote-lines small{display:block;color:var(--muted)}
.editor-actions{position:sticky;bottom:calc(12px + env(safe-area-inset-bottom));z-index:6;display:flex;flex-wrap:wrap;
  align-items:center;gap:8px 10px;padding:10px 10px 10px 16px;background:var(--raven);color:white;border-radius:14px;
  box-shadow:0 18px 30px -16px rgb(18 7 9 / .7)}
.editor-actions>span{flex:1 1 140px}
.editor-actions small{display:block;color:#afc2cc}
.editor-actions button{background:var(--coral);color:var(--raven)}
.editor-actions .editor-undo{background:none;color:white;border-color:#afc2cc}
.editor-actions :focus-visible{outline-color:var(--powder)}
.editor-foot{display:flex;gap:6px 14px;flex-wrap:wrap}
#edit-error:focus{outline:2px solid var(--raven);outline-offset:3px}
.delivery-timeline{list-style:none;margin:14px 0 0;padding:0;display:grid;gap:10px}
.delivery-timeline li{display:flex;gap:10px;align-items:flex-start;font-size:14.5px}
.delivery-timeline li>span:last-child{display:flex;flex-wrap:wrap;align-items:baseline;gap:0 9px}
.delivery-timeline small{font-size:13px;color:var(--muted)}
.step-dot{display:grid;place-items:center;flex:0 0 20px;height:20px;border-radius:50%;border:1.5px solid var(--control);font-weight:800;line-height:1}
.timeline-done .step-dot{background:#1d6b3b;border-color:#1d6b3b;color:white}
.timeline-unknown .step-dot{background:#734700;border-color:#734700;color:white}
.timeline-failed .step-dot{background:#8f1d2b;border-color:#8f1d2b;color:white}
.timeline-waiting .step-dot{border-color:#14465f;box-shadow:inset 0 0 0 3px #ddeff9}
.invoice-links{display:flex;gap:8px;flex-wrap:wrap}
#reconcile-delivery{margin-top:14px;padding:12px;border-radius:10px;background:var(--paper)}
.correction-record{border-color:var(--control)}
.correction-dialog{color:var(--raven);width:min(520px,calc(100% - 28px));max-height:calc(100% - 28px);padding:clamp(14px,4vw,24px);
  border:1px solid var(--hair);border-radius:16px;box-shadow:0 24px 50px -30px rgb(18 7 9 / .5);overflow:auto}
.correction-dialog::backdrop{background:rgb(18 7 9 / .64)}
.correction-dialog h2,.correction-dialog h3{margin-bottom:8px}
.correction-dialog form{margin:0}
.correction-options{border:0;padding:0;display:grid;gap:8px}
.correction-options legend{margin-bottom:5px;font-size:14px}
.correction-options label{display:flex;gap:10px;min-height:44px;padding:10px 12px;border:1px solid var(--control);border-radius:10px;cursor:pointer}
.correction-options label:has(input:checked){box-shadow:inset 0 0 0 1px var(--raven);border-color:var(--raven)}
.correction-options small{display:block;color:var(--muted)}
.dialog-actions{display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap;margin-top:14px}
.dialog-actions button:not(.secondary){background:var(--raven);color:white}
.correction-effects{padding:12px 12px 12px 28px;background:var(--paper);border-radius:10px}
@media(max-width:1023px){.editor-grid{grid-template-columns:minmax(0,1fr)}.editor-side{position:static}}
@media(max-width:639px){
 .invoice-row-key{display:none}
 .edit-row,.edit-row.discount{grid-template-columns:24px minmax(0,1fr) minmax(60px,auto);gap:8px}
 .edit-number{grid-row:1/5;padding-top:32px}
 .edit-row label>span:first-child{position:static;display:block;width:auto;height:auto;clip-path:none;white-space:normal;color:var(--muted);font-size:13px}
 .edit-row>label{grid-column:2/3;display:grid;grid-template-columns:42px minmax(0,1fr);align-items:center;gap:7px}
 .edit-row>label>span:first-child{position:absolute;width:1px;height:1px;clip-path:inset(50%)}
 .edit-row>label::before{content:attr(data-caption);color:var(--muted);font-size:13px}
 .edit-row.discount>label{grid-template-columns:minmax(0,1fr)}
 .edit-row.discount>label::before{content:none}
 .edit-row.discount>label>span:first-child{position:static;width:auto;height:auto;clip-path:none}
 .edit-label,.edit-row-actions{grid-column:2/-1}.edit-row-actions{justify-content:flex-start}
 .edit-amount{grid-column:3;grid-row:2/4;align-self:center;max-width:102px;padding:0;text-align:right}
 .edit-row.discount .edit-amount{grid-row:2;align-self:end;padding-bottom:10px}
 .retry-form button{position:fixed;z-index:5;inset:auto 14px calc(12px + env(safe-area-inset-bottom));margin:0;min-height:48px;
  box-shadow:0 0 0 7px var(--paper)}
}
@media print{.calc-evidence,.correction-entry,form,button{display:none!important}}

}
html:has(.owner-invoice-workflow #editor-actions:not([hidden])){scroll-padding-bottom:calc(120px + env(safe-area-inset-bottom))}
@media(max-width:639px){main:has(.owner-invoice-workflow #editor-actions:not([hidden]))>.mobile-action{display:none}}
`;

export const invoiceOwnerPageStyles=`
body{margin:0;font-size:16px;line-height:1.5}
main.owner-invoice-page{width:min(100%,1280px);margin:0 auto;padding:22px clamp(14px,3vw,36px) 52px;overflow-wrap:anywhere}
nav{display:flex;align-items:center;justify-content:space-between;gap:8px 16px;flex-wrap:wrap}
nav .apex-mini-brand{margin:0}
.invoice-heading{margin:20px 0;padding:clamp(18px,4vw,32px);display:flex;justify-content:space-between;align-items:flex-end;flex-wrap:wrap;gap:14px;
  background:var(--raven);color:white;border-radius:16px}
.invoice-heading p{color:var(--powder);margin:4px 0 0}
.invoice-heading p:first-child{margin:0 0 8px;font:600 11px Apex Mono,monospace;text-transform:uppercase;letter-spacing:.1em}
.invoice-heading h1{font-size:clamp(30px,5vw,46px);line-height:1.05;letter-spacing:-.04em;color:inherit;font-weight:900}
.invoice-heading>strong{font-size:clamp(22px,4vw,38px);line-height:1.1;letter-spacing:-.04em;overflow-wrap:anywhere}

@media(max-width:639px){main.owner-invoice-page{padding-top:12px}.invoice-heading{margin-top:12px} body:has(.retry-form){padding-bottom:calc(74px + env(safe-area-inset-bottom));scroll-padding-bottom:90px}
}
@media print{nav{display:none!important}}
`;
