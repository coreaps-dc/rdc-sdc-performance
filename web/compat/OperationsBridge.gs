/** Include only in a staging Apps Script deployment connected to test data. */
function doPost(e) {
  const respond = body => ContentService.createTextOutput(JSON.stringify(body)).setMimeType(ContentService.MimeType.JSON);
  try {
    const secret = PropertiesService.getScriptProperties().getProperty('OPERATIONS_BRIDGE_KEY');
    const text = e && e.postData && e.postData.contents;
    if (!secret || !text || text.length > 150000) return respond({ok:false,error:'Akses ditolak.'});
    const {payload,signature} = JSON.parse(text);
    if (typeof payload !== 'string' || typeof signature !== 'string' || !/^[a-f0-9]{64}$/.test(signature)) {
      return respond({ok:false,error:'Akses ditolak.'});
    }
    const expected = Utilities.computeHmacSha256Signature(payload, secret)
      .map(b => (b & 255).toString(16).padStart(2,'0')).join('');
    let mismatch = 0;
    for (let i=0;i<expected.length;i++) mismatch |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
    if (mismatch) return respond({ok:false,error:'Akses ditolak.'});
    const {at,fn,args} = JSON.parse(payload);
    if (!Number.isFinite(at) || Math.abs(Date.now()-at)>60000 || !Array.isArray(args) || args.length>5) {
      return respond({ok:false,error:'Permintaan kedaluwarsa atau tidak valid.'});
    }
    const actions = {
      loginUser, logoutUser, getBootstrap, getDashboardData, getHistoryData,
      getDailyInputState, submitDailyInput, addDailyDemand, reviseDailyDemand, updateDailyResource,
      getPlanInbound, refreshPlanInbound, savePlanInboundShift, savePlanInboundConfirmation, savePlanInboundCbm,
      getPlanOutbound, refreshPlanOutbound, savePlanOutboundShift, savePlanOutboundConversion,
      getOutboundBulkSelection, saveOutboundBulkSelection, getOutboundRealization, confirmOutboundRealization,
      getProductivityData, getProductivityQueue, saveProductivity, decideProductivityRequest,
      saveDcHours, saveUser, addMaster
    };
    if (!Object.prototype.hasOwnProperty.call(actions,fn)) return respond({ok:false,error:'Aksi tidak tersedia.'});
    return respond({ok:true,value:actions[fn](...args)});
  } catch (err) {
    return respond({ok:false,error:err.message||'Permintaan gagal.'});
  }
}
