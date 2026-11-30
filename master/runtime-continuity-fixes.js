/* ED & DU — continuity fixes: anamnesis file capture and coupon persistence in Neon.
   Additive runtime: the approved Master V46 visual artifact is unchanged. */
(function () {
  'use strict';
  const MAX_SIDE = 1280;
  const MAX_FILE_BYTES = 2 * 1024 * 1024;
  const toast = message => { try { if (typeof window.toast === 'function') window.toast(message); } catch (_) {} };
  window.__EDDU_ANAMNESIS_FILES = window.__EDDU_ANAMNESIS_FILES || {};

  const readAsDataUrl = file => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('Falha ao ler o arquivo.'));
    reader.readAsDataURL(file);
  });
  async function compressImage(file) {
    const source = await readAsDataUrl(file);
    const image = await new Promise((resolve, reject) => { const img = new Image(); img.onload = () => resolve(img); img.onerror = () => reject(new Error('Imagem inválida.')); img.src = source; });
    const scale = Math.min(1, MAX_SIDE / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(image.width * scale);
    canvas.height = Math.round(image.height * scale);
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.75);
  }
  async function captureFile(file) {
    const isImage = /^image\//.test(file.type);
    if (!isImage && file.size > MAX_FILE_BYTES) throw new Error(file.name + ': arquivo acima de 2 MB.');
    const dataUrl = isImage ? await compressImage(file) : await readAsDataUrl(file);
    return { name:file.name, type:isImage ? 'image/jpeg' : (file.type || 'application/octet-stream'), size:file.size, data_url:dataUrl, captured_at:new Date().toISOString() };
  }
  document.addEventListener('change', event => {
    const input = event.target;
    if (!input?.matches?.('#anamFiles') || !input.files?.length) return;
    const files = [...input.files];
    window.__EDDU_ANAMNESIS_PENDING = Promise.all(files.map(async file => {
      try { window.__EDDU_ANAMNESIS_FILES[file.name] = await captureFile(file); }
      catch (error) { toast('Anexo não preparado: ' + String(error?.message || error)); }
    })).finally(() => { window.__EDDU_ANAMNESIS_PENDING = null; });
  }, true);

  const COUPON_TYPES = { percent:'percent', fixed:'fixed', service:'service' };
  const rows = key => Array.isArray(window.data?.[key]) ? window.data[key] : [];
  const serviceIdByName = name => {
    const needle = String(name || '').trim().toLowerCase();
    return needle ? rows('services').find(s => String(s.name || '').trim().toLowerCase() === needle)?.id || null : null;
  };
  function couponPayload(c) {
    const expires = String(c.expiresAt || c.expires_at || '').trim();
    return {
      code:String(c.code).trim().toUpperCase(),
      type:COUPON_TYPES[c.type],
      value:Number(c.value) || 0,
      service_id:serviceIdByName(c.service),
      active:true,
      expires_at:expires ? new Date(expires.length === 10 ? expires + 'T23:59:59' : expires).toISOString() : null,
      usage_count:Number(c.uses || 0),
      metadata:{ client:c.client || null, source:c.source || 'Manual', service_name:c.service || null }
    };
  }
  async function persistNewCoupons() {
    const list = Array.isArray(window.state?.coupons) ? window.state.coupons : [];
    const pending = list.filter(c => c && !c.id && !c.__edduSaving && c.code && COUPON_TYPES[c.type]);
    for (const coupon of pending) {
      coupon.__edduSaving = true;
      try {
        const saved = await window.EDDU_NEON_API.insert('coupons', couponPayload(coupon));
        if (!saved?.id) throw new Error('O Neon não confirmou o cupom.');
        coupon.id = saved.id;
        toast('Cupom ' + saved.code + ' salvo no Neon.');
      } catch (error) {
        console.error('[EDDU] coupon persistence failed', error);
        toast('Cupom ' + coupon.code + ' NÃO foi salvo no Neon: ' + String(error?.message || error));
      } finally {
        delete coupon.__edduSaving;
      }
    }
  }
  function wrapCouponCreator(name) {
    const original = window[name];
    if (typeof original !== 'function' || original.__edduWrapped) return;
    const wrapped = function () {
      const result = original.apply(this, arguments);
      persistNewCoupons();
      return result;
    };
    wrapped.__edduWrapped = true;
    window[name] = wrapped;
  }
  function legacyCoupon(row) {
    const limitReached = row.usage_limit != null && Number(row.usage_count || 0) >= Number(row.usage_limit);
    const expired = row.expires_at && new Date(row.expires_at).getTime() < Date.now();
    const serviceName = rows('services').find(s => s.id === row.service_id)?.name || row.metadata?.service_name || '';
    return {
      id:row.id, code:row.code, type:row.type, value:Number(row.value || 0),
      discountType:row.type === 'percent' ? 'percentual' : row.type === 'fixed' ? 'valor' : 'serviço',
      service:serviceName, client:row.metadata?.client || '', source:row.metadata?.source || 'Neon',
      status:!row.active ? 'Inativo' : expired ? 'Expirado' : limitReached ? 'Usado' : 'Disponível',
      createdAt:row.created_at, expiresAt:row.expires_at ? String(row.expires_at).slice(0, 10) : '', uses:Number(row.usage_count || 0)
    };
  }
  function mergeNeonCoupons() {
    if (!window.state) return;
    const local = Array.isArray(window.state.coupons) ? window.state.coupons : [];
    const neon = rows('coupons');
    const neonCodes = new Set(neon.map(c => String(c.code || '').toUpperCase()));
    window.state.coupons = [...neon.map(legacyCoupon), ...local.filter(c => !c?.id && !neonCodes.has(String(c?.code || '').toUpperCase()))];
  }
  window.addEventListener('eddu-neon-sync-complete', () => { mergeNeonCoupons(); persistNewCoupons(); });
  window.addEventListener('eddu-neon-data-changed', event => { if (event.detail?.entity === 'coupons') mergeNeonCoupons(); });
  wrapCouponCreator('createManualCouponV32');
  wrapCouponCreator('createManualCoupon');
  window.EDDU_CONTINUITY_RUNTIME_READY = true;
})();
