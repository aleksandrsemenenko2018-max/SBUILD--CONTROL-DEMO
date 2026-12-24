// These panels are mounted independently. Event delegation keeps table rows,
// draft inputs and their handlers intact across pagination and viewport changes.
const regions = ':is(#projectFxHistory [data-fx-scroll], #attendanceSummary, #weeklyFinanceTable, ' +
  '#estimateWorkerCosts [data-estimate-cost-region], #internalWorkReport [data-internal-work-table], ' +
  '#projectLedgerChart .finance-chart-table, #pdfEstimateTableRegion)';
const desktop = matchMedia('screen and (min-width:750px)');
const style = document.createElement('style');
style.media = desktop.media;
style.textContent = `
  ${regions} {
    min-inline-size:0; max-inline-size:100%; max-block-size:min(60vh,34rem);
    overflow:auto; scroll-padding-block-start:5rem;
  }
  ${regions}:focus-visible {
    outline:2px solid currentColor; outline-offset:-2px;
  }
  ${regions} table { width:100%; border-spacing:0; text-align:start }
  ${regions} thead {
    position:sticky; inset-block-start:0; z-index:1;
    background:var(--surface,#192530); box-shadow:0 1px var(--border,#394652);
  }
  ${regions} :is(th,td) {
    padding:.4rem .55rem; line-height:1.45; vertical-align:middle;
    border-bottom:1px solid var(--border,#394652);
  }
  ${regions} th[scope=col] { white-space:normal; min-inline-size:6rem }
  ${regions}:not(#pdfEstimateTableRegion) tbody :is(th[scope=row],td:first-child),
  #projectFxHistory [data-fx-scroll] td:last-child,
  #attendanceSummary table:last-child td:is(:nth-child(2),:last-child),
  #pdfEstimateTableRegion td:nth-child(n+8) {
    overflow-wrap:anywhere; min-inline-size:10rem; max-inline-size:28rem;
  }
  #attendanceSummary table:first-child :is(th,td):not(:first-child),
  #estimateWorkerCosts [data-estimate-cost-region] :is(th,td):nth-child(n+2):nth-child(-n+4),
  #internalWorkReport [data-internal-work-table] th[scope=col]:not(:first-child) {
    text-align:end; font-variant-numeric:tabular-nums;
  }
  #estimateWorkerCosts [data-estimate-cost-region] td:nth-child(n+3):nth-child(-n+4),
  #weeklyFinanceTable td:nth-child(n+2):nth-child(-n+4),
  #internalWorkReport [data-internal-work-table] td,
  #projectLedgerChart .finance-chart-table td,
  #projectFxHistory [data-fx-scroll] td:not(:last-child) { white-space:nowrap }
  #pdfEstimateTableRegion :is(input:not([type=checkbox]),select) { min-inline-size:9rem }
  #pdfEstimateTableRegion td:nth-child(2) input { min-inline-size:16rem }
  #pdfEstimateTableRegion td:nth-child(n+8) { min-inline-size:14rem }
  ${regions} :is(input,button,select):focus-visible {
    outline:2px solid currentColor; outline-offset:2px;
  }
`;
document.head.append(style);

document.addEventListener('keydown',event=>{
  const region = event.target;
  if (!desktop.matches || event.defaultPrevented || event.altKey || event.metaKey ||
      event.ctrlKey || event.shiftKey || !region.matches?.(regions)) return;
  // Preserve platform shortcuts and native text editing in descendant fields.
  if ((event.key==='Home' || event.key==='End') && region.scrollWidth>region.clientWidth) {
    event.preventDefault();
    region.scrollLeft = event.key==='Home' ? 0 : region.scrollWidth;
  } else if ((event.key==='PageUp' || event.key==='PageDown') && region.scrollHeight>region.clientHeight) {
    const height = region.querySelector('thead')?.offsetHeight || 0;
    const step = Math.max(1,region.clientHeight-height-24);
    const before = region.scrollTop;
    region.scrollTop += event.key==='PageUp' ? -step : step;
    if (before!==region.scrollTop) event.preventDefault();
  }
});
