// ==================== ACUARELA PRO (NIVEL PHIDIAS / CYBERCOLEGIOS) ====================

// 1. FIRMA ESCANEADA DE LA DIRECTORA + IMAGEN QR BANCOLOMBIA (CONFIGURACIÓN)
async function subirFirmaDirectora(e) {
  const file = e.target.files[0];
  if (!file) return;
  mostrarToast('⏳ Subiendo firma de la Directora...');
  const ruta = `branding/firma_directora_${Date.now()}.png`;
  const { error } = await db.storage.from('kinder-archivos').upload(ruta, file, { upsert: true });
  if (error) return mostrarToast('Error subiendo firma: ' + error.message);
  const url = db.storage.from('kinder-archivos').getPublicUrl(ruta).data.publicUrl;
  await db.from('kinder_jardines').update({ firma_directora_url: url }).eq('id', jardinActual.id);
  jardinActual.firma_directora_url = url;
  const prev = document.getElementById('prevFirmaDirectora');
  if (prev) { prev.src = url; prev.classList.remove('hidden'); }
  mostrarToast('✅ Firma oficial guardada. Saldrá en todos los certificados y boletines.');
}

async function subirImagenQRBancolombia(e) {
  const file = e.target.files[0];
  if (!file) return;
  mostrarToast('⏳ Subiendo imagen de QR Bancolombia...');
  const ruta = `branding/qr_bancolombia_${Date.now()}.png`;
  const { error } = await db.storage.from('kinder-archivos').upload(ruta, file, { upsert: true });
  if (error) return mostrarToast('Error subiendo QR: ' + error.message);
  const url = db.storage.from('kinder-archivos').getPublicUrl(ruta).data.publicUrl;
  await db.from('kinder_jardines').update({ qr_bancolombia_img_url: url }).eq('id', jardinActual.id);
  jardinActual.qr_bancolombia_img_url = url;
  mostrarToast('✅ QR Bancolombia actualizado.');
}

// 2. FLUJO DE PAGO QR BANCOLOMBIA CON MONTO ÚNICO (IDENTIFICACIÓN AUTOMÁTICA)
solicitarYPagarCertificado = async function (estId, nombreEst, nivel, sedeId, sedeNombre, tipo, valor, label) {
  if (tipo === 'pazysalvo') {
    const est = estudiantes.find(x => x.id === estId);
    if (est && est.estado_pago !== 'Al día') {
      return mostrarToast('🔒 Para obtener el Paz y Salvo primero debes estar al día en pensión.');
    }
  }

  // Si tienen llave Wompi activa, usa pago instantáneo Wompi
  if (jardinActual?.wompi_public_key && valor > 0) {
    const { data: req } = await db.from('kinder_certificados_pagos').insert([{
      jardin_id: jardinActual.id, estudiante_id: estId, tipo, valor, monto_unico: valor, estado: 'Pendiente'
    }]).select().single();
    localStorage.setItem('okk_pago_cert_data', JSON.stringify({
      reqId: req.id, estId, nombreEst, nivel, sedeId, sedeNombre, tipo, valor, label
    }));
    const ref = `CERT-${tipo.toUpperCase()}-${estId.slice(0, 6)}-${Date.now()}`;
    window.location.href = `https://checkout.wompi.co/p/?public-key=${encodeURIComponent(jardinActual.wompi_public_key)}&currency=COP&amount-in-cents=${valor * 100}&reference=${ref}&redirect-url=${encodeURIComponent(window.location.origin + window.location.pathname)}`;
    return;
  }

  // Si cobran por QR Bancolombia tradicional -> Asignar monto único (+$1 a $99) para auto-conciliación
  const centavosUnicos = valor > 0 ? Math.floor(Math.random() * 89) + 11 : 0;
  const montoUnico = valor + centavosUnicos;

  const { data: req } = await db.from('kinder_certificados_pagos').insert([{
    jardin_id: jardinActual.id,
    estudiante_id: estId,
    tipo,
    valor,
    monto_unico: montoUnico,
    estado: valor === 0 ? 'Pagado' : 'Pendiente'
  }]).select().single();

  if (valor === 0) {
    await cargarPagosCertificados();
    return generarPdfCertificadoPagado(nombreEst, nivel, tipo, sedeNombre, req.id.slice(0, 8).toUpperCase());
  }

  abrirModalQRBancolombia(label, montoUnico, req.id);
  await cargarPagosCertificados();
};

function abrirModalQRBancolombia(label, montoUnico, reqId) {
  const modal = document.getElementById('modalQRBancolombia');
  if (!modal) return;
  const qrSrc = jardinActual?.qr_bancolombia_img_url || `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(jardinActual?.pago_qr_url || 'QR-BANCOLOMBIA')}`;
  document.getElementById('qrModalImg').src = qrSrc;
  document.getElementById('qrModalConcepto').textContent = label;
  document.getElementById('qrModalMonto').textContent = formatoCOP(montoUnico);
  modal.dataset.reqId = reqId;
  modal.classList.remove('hidden');
}

async function verificarEstadoPagoModal() {
  const modal = document.getElementById('modalQRBancolombia');
  const reqId = modal?.dataset?.reqId;
  if (!reqId) return;
  mostrarToast('🔎 Verificando pago en el sistema...');
  const { data } = await db.from('kinder_certificados_pagos').select('*').eq('id', reqId).maybeSingle();
  if (data && data.estado === 'Pagado') {
    modal.classList.add('hidden');
    mostrarToast('✅ ¡Pago confirmado automáticamente! Ya puedes descargar tu certificado.');
    await cargarPagosCertificados();
  } else {
    mostrarToast('⏳ Aún no llega la alerta de Bancolombia. Espera 1 minuto y vuelve a tocar Verificar.');
  }
}

// 3. CERTIFICADO CON FIRMA ESCANEADA OFICIAL
generarPdfCertificadoPagado = function (nombre, nivel, tipo, sedeNombre, codigoVerificacion) {
  const fechaLarga = new Date().toLocaleDateString('es-CO', { year: 'numeric', month: 'long', day: 'numeric' });
  const titulo = tipo === 'estudio' ? 'CERTIFICADO DE ESTUDIO' : 'CERTIFICADO DE PAZ Y SALVO';
  const firmaHtml = jardinActual?.firma_directora_url
    ? `<img src="${jardinActual.firma_directora_url}" alt="Firma" style="height:60px; object-fit:contain; margin-bottom:4px;">`
    : `<div style="height:45px;"></div>`;
  const cuerpo = tipo === 'estudio'
    ? `Que el(la) estudiante <strong>${nombre.toUpperCase()}</strong> se encuentra debidamente matriculado(a) y cursando actualmente el nivel <strong>${nivel}</strong> en nuestra institución (Sede: <strong>${sedeNombre}</strong>) durante el año lectivo vigente.`
    : `Que el(la) estudiante <strong>${nombre.toUpperCase()}</strong>, perteneciente al nivel <strong>${nivel}</strong> (Sede: <strong>${sedeNombre}</strong>), se encuentra a <strong>PAZ Y SALVO</strong> por todo concepto financiero con nuestra institución a la fecha.`;

  const w = window.open('', '_blank', 'width=760,height=680');
  w.document.write(`
    <div style="font-family: 'Georgia', serif; padding: 50px; border: 2px solid #1e3a8a; border-radius: 8px; max-width: 650px; margin: 20px auto; color: #0f172a;">
      <div style="text-align: center; border-bottom: 2px solid #2563eb; padding-bottom: 16px; margin-bottom: 28px;">
        <h2 style="color: #1e3a8a; margin: 0; font-family: Arial, sans-serif;">JARDÍN INFANTIL ACUARELA</h2>
        <p style="font-size: 13px; color: #475569; margin: 4px 0 0 0; font-family: Arial, sans-serif;">Sede: ${sedeNombre}</p>
      </div>
      <h3 style="text-align: center; font-family: Arial, sans-serif; letter-spacing: 1.5px; margin-bottom: 24px;">${titulo}</h3>
      <p style="text-align: center; font-weight: bold; font-family: Arial, sans-serif; font-size: 13px; margin-bottom: 20px;">LA DIRECCIÓN GENERAL CERTIFICA:</p>
      <p style="line-height: 1.9; font-size: 15px; text-align: justify;">${cuerpo}</p>
      <p style="line-height: 1.8; font-size: 14px; margin-top: 24px;">Se expide en la ciudad de Bogotá D.C., el <strong>${fechaLarga}</strong>.</p>
      <div style="margin-top: 40px; display: flex; justify-content: space-between; align-items: flex-end;">
        <div style="width: 240px; font-size: 12px; font-family: Arial, sans-serif;">
          ${firmaHtml}
          <div style="border-top: 1px solid #334155; padding-top: 6px;">
            <strong>Dirección General</strong><br>Jardín Infantil Acuarela
          </div>
        </div>
        <div style="text-align: right; font-size: 10px; color: #64748b; font-family: monospace;">
          Código verificación:<br><strong>ACU-${codigoVerificacion}</strong>
        </div>
      </div>
      <div style="margin-top: 30px; text-align: center;">
        <button onclick="window.print()" style="padding: 10px 24px; background: #2563eb; color: white; border: none; border-radius: 8px; font-weight: bold; font-family: Arial, sans-serif; cursor: pointer;">🖨️ Imprimir / Guardar PDF</button>
      </div>
    </div>
  `);
};

// 4. HISTORIAL DE PAGOS Y RECIBO DE CAJA EN PDF PARA PADRES
function renderHistorialPagosPadres() {
  const cont = document.getElementById('tablaHistorialPagosPadre');
  if (!cont) return;
  const idsVisibles = getEstudiantesVisibles().map(e => e.id);
  const misPagos = pagos.filter(p => idsVisibles.includes(p.estudiante_id));

  cont.innerHTML = misPagos.length ? misPagos.map(p => {
    const est = estudiantes.find(e => e.id === p.estudiante_id) || {};
    return `
      <tr>
        <td class="p-3 text-xs">${p.fecha_pago || (p.created_at || '').slice(0, 10)}</td>
        <td class="p-3 font-bold text-xs">${est.nombre_completo || '—'}</td>
        <td class="p-3 text-xs">${p.concepto}</td>
        <td class="p-3 font-bold text-emerald-600 text-xs">${formatoCOP(p.monto)}</td>
        <td class="p-3 text-right">
          <button onclick="imprimirReciboCaja('${p.id}')" class="px-3 py-1 rounded-lg bg-sky-50 text-primary text-xs font-bold hover:bg-sky-100">🧾 Recibo PDF</button>
        </td>
      </tr>
    `;
  }).join('') : `<tr><td colspan="5" class="p-4 text-center text-xs text-slate-400">Aún no hay pagos registrados.</td></tr>`;
}

function imprimirReciboCaja(pagoId) {
  const p = pagos.find(x => x.id === pagoId);
  if (!p) return;
  const est = estudiantes.find(e => e.id === p.estudiante_id) || {};
  const w = window.open('', '_blank', 'width=600,height=520');
  w.document.write(`
    <div style="font-family: Arial, sans-serif; padding: 32px; border: 2px solid #0f172a; border-radius: 12px; max-width: 520px; margin: 20px auto;">
      <div style="display:flex; justify-content:space-between; border-bottom:2px solid #e2e8f0; padding-bottom:12px;">
        <div><h2 style="margin:0; color:#2563eb;">Jardín Infantil Acuarela</h2><small>Recibo de Caja Oficial</small></div>
        <div style="text-align:right;"><strong>No. RC-${p.id.slice(0,6).toUpperCase()}</strong><br><small>${p.fecha_pago || hoyISO}</small></div>
      </div>
      <p style="margin-top:18px;"><strong>Estudiante:</strong> ${est.nombre_completo || '—'} (${est.nivel || ''})</p>
      <p><strong>Acudiente:</strong> ${est.acudiente_nombre || '—'}</p>
      <p><strong>Concepto:</strong> ${p.concepto}</p>
      <p><strong>Método de pago:</strong> ${p.metodo_pago || 'QR Bancolombia'}</p>
      <div style="background:#f0fdf4; border:1px solid #86efac; padding:14px; border-radius:8px; margin:18px 0; text-align:center;">
        <span style="font-size:12px; color:#166534;">VALOR RECIBIDO</span><br>
        <strong style="font-size:24px; color:#15803d;">${formatoCOP(p.monto)}</strong>
      </div>
      <div style="text-align:center; margin-top:20px;">
        <button onclick="window.print()" style="padding:10px 20px; background:#2563eb; color:#fff; border:none; border-radius:8px; font-weight:bold; cursor:pointer;">🖨️ Imprimir / Guardar PDF</button>
      </div>
    </div>
  `);
}

// 5. CARNET ESTUDIANTIL DIGITAL CON QR (VALIDACIÓN DE RECOGIDA EN PORTERÍA)
function renderCarnetDigital() {
  const cont = document.getElementById('gridCarnetsDigitales');
  if (!cont) return;
  const lista = getEstudiantesVisibles();
  if (!lista.length) {
    cont.innerHTML = `<p class="text-xs text-slate-400">Sin estudiantes vinculados.</p>`;
    return;
  }

  cont.innerHTML = lista.map(e => {
    const auts = autorizados.filter(a => a.estudiante_nombre.toLowerCase().includes(e.nombre_completo.toLowerCase()));
    const textoQR = `ACUARELA | Alumno: ${e.nombre_completo} | Curso: ${e.nivel} | Acudiente: ${e.acudiente_nombre} | Autorizados: ${auts.map(a => a.persona_nombre + ' CC:' + a.documento).join(', ') || 'Solo padres'}`;
    const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=140x140&data=${encodeURIComponent(textoQR)}`;
    return `
      <div class="bg-gradient-to-br from-sky-600 to-blue-800 text-white rounded-3xl p-5 shadow-lg max-w-sm space-y-4">
        <div class="flex justify-between items-center border-b border-white/20 pb-3">
          <div>
            <p class="text-[10px] uppercase tracking-widest text-sky-200 font-bold">Carnet Estudiantil Digital</p>
            <h4 class="font-heading font-extrabold text-base">Jardín Infantil Acuarela</h4>
          </div>
          <span class="px-2.5 py-1 rounded-full bg-white/20 text-[11px] font-bold">${e.nivel}</span>
        </div>
        <div class="flex items-center gap-4">
          <img src="${qrUrl}" alt="QR Portería" class="w-24 h-24 rounded-xl bg-white p-1.5 shrink-0">
          <div class="text-xs space-y-1">
            <p class="font-extrabold text-base leading-tight">${e.nombre_completo}</p>
            <p class="text-sky-100"><strong>Acudiente:</strong> ${e.acudiente_nombre}</p>
            <p class="text-amber-200"><strong>Alergias:</strong> ${e.alergias_notas || 'Ninguna'}</p>
          </div>
        </div>
        <div class="bg-white/10 rounded-xl p-2.5 text-[11px]">
          <strong>🛡️ Autorizados para recoger:</strong> ${auts.length ? auts.map(a => `${a.persona_nombre} (${a.parentesco})`).join(' • ') : 'Solo acudientes registrados'}
        </div>
      </div>
    `;
  }).join('');
}

// 6. ESCALA DE VALORACIÓN PREESCOLAR EN BOLETINES
const _guardarInformeOrigPro = guardarInformePeriodo;
guardarInformePeriodo = async function (e) {
  e.preventDefault();
  const estId = document.getElementById('infEstudianteId').value;
  const est = estudiantes.find(x => x.id === estId);
  const fileInput = document.getElementById('infArchivoPdf');
  const file = fileInput?.files?.[0];
  let urlPdf = null;
  if (file) {
    if (!validarSoloPDF(file)) { fileInput.value = ''; return; }
    urlPdf = await subirArchivoStorage(file, 'informes-periodo');
  }

  const valoraciones = {
    cognitiva: document.getElementById('valCognitiva')?.value || 'Logrado',
    comunicativa: document.getElementById('valComunicativa')?.value || 'Logrado',
    socioafectiva: document.getElementById('valSocioafectiva')?.value || 'Logrado',
    corporal: document.getElementById('valCorporal')?.value || 'Logrado'
  };

  const datosFormulario = {
    cognitiva: document.getElementById('infCognitiva')?.value.trim() || '',
    comunicativa: document.getElementById('infComunicativa')?.value.trim() || '',
    socioafectiva: document.getElementById('infSocioafectiva')?.value.trim() || '',
    corporal: document.getElementById('infCorporal')?.value.trim() || '',
    docente: usuarioActual.nombre_completo
  };

  const { error } = await db.from('kinder_informes_periodo').insert([{
    estudiante_id: estId,
    sede_id: est?.sede_id || null,
    periodo: document.getElementById('infPeriodo').value,
    anio: Number(document.getElementById('infAnio').value) || new Date().getFullYear(),
    url_pdf: urlPdf,
    datos_formulario: datosFormulario,
    valoraciones,
    observaciones: document.getElementById('infObservaciones')?.value.trim() || ''
  }]);

  if (error) mostrarToast('Error guardando boletín: ' + error.message);
  else { e.target.reset(); mostrarToast('✅ Boletín preescolar guardado'); await cargarInformesPeriodo(); }
};

imprimirInformeFormulario = function (infId) {
  const inf = informesPeriodo.find(x => x.id === infId);
  if (!inf) return;
  const est = estudiantes.find(e => e.id === inf.estudiante_id) || {};
  const d = inf.datos_formulario || {};
  const v = inf.valoraciones || {};
  const firmaHtml = jardinActual?.firma_directora_url
    ? `<img src="${jardinActual.firma_directora_url}" style="height:55px; object-fit:contain;">`
    : `<div style="height:40px;"></div>`;

  const badge = (txt) => `<span style="padding:2px 8px; border-radius:99px; font-size:11px; font-weight:bold; background:${txt==='Logrado'?'#dcfce7':txt==='En proceso'?'#fef9c3':'#fee2e2'}; color:${txt==='Logrado'?'#166534':txt==='En proceso'?'#854d0e':'#991b1b'};">${txt||'Logrado'}</span>`;

  const w = window.open('', '_blank', 'width=760,height=720');
  w.document.write(`
    <div style="font-family: Arial, sans-serif; padding: 40px; max-width: 680px; margin: 0 auto; color: #1e293b; border: 2px solid #2563eb; border-radius: 14px;">
      <div style="text-align: center; border-bottom: 2px solid #e2e8f0; padding-bottom: 14px; margin-bottom: 20px;">
        <h2 style="color: #2563eb; margin: 0;">Jardín Infantil Acuarela</h2>
        <h3 style="margin: 6px 0 0 0;">BOLETÍN PEDAGÓGICO — ${inf.periodo} (${inf.anio})</h3>
      </div>
      <p><strong>Estudiante:</strong> ${est.nombre_completo || '—'} &nbsp;|&nbsp; <strong>Curso:</strong> ${est.nivel || '—'} &nbsp;|&nbsp; <strong>Maestra:</strong> ${d.docente || '—'}</p>
      <table style="width:100%; border-collapse:collapse; margin-top:16px; font-size:13px;">
        <tr style="background:#f1f5f9;"><th style="padding:8px; text-align:left; border:1px solid #cbd5e1;">Dimensión</th><th style="padding:8px; border:1px solid #cbd5e1;">Valoración</th><th style="padding:8px; text-align:left; border:1px solid #cbd5e1;">Detalle</th></tr>
        <tr><td style="padding:8px; border:1px solid #cbd5e1;"><strong>Cognitiva</strong></td><td style="padding:8px; text-align:center; border:1px solid #cbd5e1;">${badge(v.cognitiva)}</td><td style="padding:8px; border:1px solid #cbd5e1;">${d.cognitiva || '—'}</td></tr>
        <tr><td style="padding:8px; border:1px solid #cbd5e1;"><strong>Comunicativa</strong></td><td style="padding:8px; text-align:center; border:1px solid #cbd5e1;">${badge(v.comunicativa)}</td><td style="padding:8px; border:1px solid #cbd5e1;">${d.comunicativa || '—'}</td></tr>
        <tr><td style="padding:8px; border:1px solid #cbd5e1;"><strong>Socioafectiva</strong></td><td style="padding:8px; text-align:center; border:1px solid #cbd5e1;">${badge(v.socioafectiva)}</td><td style="padding:8px; border:1px solid #cbd5e1;">${d.socioafectiva || '—'}</td></tr>
        <tr><td style="padding:8px; border:1px solid #cbd5e1;"><strong>Corporal / Motriz</strong></td><td style="padding:8px; text-align:center; border:1px solid #cbd5e1;">${badge(v.corporal)}</td><td style="padding:8px; border:1px solid #cbd5e1;">${d.corporal || '—'}</td></tr>
      </table>
      <div style="background: #f8fafc; padding: 14px; border-radius: 8px; border: 1px solid #cbd5e1; margin-top: 16px;">
        <strong>📝 Observaciones Generales:</strong>
        <p style="margin: 6px 0 0 0; white-space: pre-line;">${inf.observaciones || 'Sin observaciones adicionales.'}</p>
      </div>
      <div style="margin-top: 32px; width: 220px; font-size: 12px;">
        ${firmaHtml}
        <div style="border-top: 1px solid #64748b; padding-top: 4px;"><strong>Dirección General</strong><br>Jardín Infantil Acuarela</div>
      </div>
      <div style="margin-top: 25px; text-align: center;">
        <button onclick="window.print()" style="padding: 10px 22px; background: #2563eb; color: #fff; border: none; border-radius: 8px; font-weight: bold; cursor: pointer;">🖨️ Imprimir / Guardar PDF</button>
      </div>
    </div>
  `);
};

// Conectar recargas automáticas
const _recargarTodoOrigPro = recargarTodo;
recargarTodo = async function () {
  await _recargarTodoOrigPro();
  renderHistorialPagosPadres();
  renderCarnetDigital();
};
// 7. LÍMITE MÁXIMO DE 3 PERSONAS AUTORIZADAS A RECOGER POR ESTUDIANTE
const _guardarAutorizadoOrig = guardarAutorizado;
guardarAutorizado = async function (e) {
  e.preventDefault();
  const nombreEst = document.getElementById('autEstudiante').value.trim().toLowerCase();
  const existentes = autorizados.filter(a => a.estudiante_nombre.trim().toLowerCase() === nombreEst);

  if (existentes.length >= 3) {
    return mostrarToast('⚠️ Máximo 3 personas autorizadas por estudiante. Elimina una para agregar otra.');
  }
  await _guardarAutorizadoOrig(e);
  renderCarnetDigital();
};

// 8. RENDERIZAR CARNET DIGITAL CADA VEZ QUE SE TOCA LA PESTAÑA
const _mostrarSubtabOrigPro = mostrarSubtab;
mostrarSubtab = function (sub) {
  _mostrarSubtabOrigPro(sub);
  if (sub === 'carnet') {
    renderCarnetDigital();
  }
};
// 9. BLINDAJE: ELIMINAR BLOQUES DE VALORACIONES SUELTOS Y OCULTAR A PADRES
function limpiarValoracionesSueltas() {
  document.querySelectorAll('#valCognitiva').forEach(el => {
    const caja = el.closest('.grid');
    const dentroDeFormInforme = el.closest('#sub-informes form');
    // Si quedó fuera del formulario de informes, se elimina de la pantalla
    if (!dentroDeFormInforme && caja) {
      caja.remove();
    } else if (usuarioActual?.rol === 'Familiar' && caja) {
      // Si es padre/familiar, nunca puede verlo
      caja.style.display = 'none';
    }
  });
}

const _aplicarUIOrigBlindaje = aplicarUI;
aplicarUI = function () {
  _aplicarUIOrigBlindaje();
  limpiarValoracionesSueltas();
};

const _mostrarSubtabOrigBlindaje = mostrarSubtab;
mostrarSubtab = function (sub) {
  _mostrarSubtabOrigBlindaje(sub);
  limpiarValoracionesSueltas();
};
// 9. BLINDAJE TOTAL: ELIMINAR CAMPOS DE INFORMES SUELTOS Y OCULTAR FORMULARIO A PADRES
function limpiarFormularioInformesSuelto() {
  const idsInforme = [
    'valCognitiva', 'valComunicativa', 'valSocioafectiva', 'valCorporal',
    'infCognitiva', 'infComunicativa', 'infSocioafectiva', 'infCorporal',
    'infObservaciones', 'infArchivoPdf', 'btnSubirInforme', 'infEstudianteId', 'infPeriodo', 'infAnio'
  ];

  idsInforme.forEach(id => {
    document.querySelectorAll('#' + id).forEach(el => {
      const dentroDeSubInformes = el.closest('#sub-informes');
      const formPadre = el.closest('form');

      // 1) Si quedó suelto fuera de #sub-informes, eliminarlo de la pantalla
      if (!dentroDeSubInformes) {
        const contenedor = el.closest('div.sm\\:col-span-2, div.sm\\:col-span-3, div.flex, div.grid');
        if (contenedor && !contenedor.closest('.subtab-panel') && contenedor.id !== 'sec-familia') {
          contenedor.remove();
        } else {
          el.remove();
        }
        return;
      }

      // 2) Si el usuario es Familiar (Padre), ocultar por completo el formulario de creación
      if (usuarioActual?.rol === 'Familiar' && formPadre) {
        formPadre.style.display = 'none';
      }
    });
  });

  // Asegurar que la lista de informes solo se vea dentro de #sub-informes
  document.querySelectorAll('#listaInformesPeriodo').forEach(el => {
    if (!el.closest('#sub-informes')) el.remove();
  });
}

const _aplicarUIOrigBlindaje = aplicarUI;
aplicarUI = function () {
  _aplicarUIOrigBlindaje();
  limpiarFormularioInformesSuelto();
};

const _mostrarSubtabOrigBlindaje = mostrarSubtab;
mostrarSubtab = function (sub) {
  _mostrarSubtabOrigBlindaje(sub);
  limpiarFormularioInformesSuelto();
};

// Ejecutar también al cargar la página
window.addEventListener('load', () => setTimeout(limpiarFormularioInformesSuelto, 500));
