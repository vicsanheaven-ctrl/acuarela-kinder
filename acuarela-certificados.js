// ==================== CERTIFICADOS CON COSTO INDEPENDIENTE ====================
let pagosCertificados = [];

async function cargarPagosCertificados() {
  const { data } = await db
    .from('kinder_certificados_pagos')
    .select('*')
    .eq('jardin_id', jardinActual.id)
    .order('created_at', { ascending: false });
  pagosCertificados = data || [];
  renderCertificados();
}

// Sobrescribe renderCertificados para cobrar cada certificado por separado
renderCertificados = function () {
  const lista = getEstudiantesVisibles();
  const cont = document.getElementById('listaCertificados');
  if (!cont) return;

  const valEstudio = Number(jardinActual?.valor_cert_estudio ?? 15000);
  const valPaz = Number(jardinActual?.valor_cert_pazysalvo ?? 10000);
  const esDirectora = usuarioActual.rol === 'Directora';

  if (!lista.length) {
    cont.innerHTML = `<p class="text-xs text-slate-400">Sin estudiantes vinculados.</p>`;
    return;
  }

  cont.innerHTML = `
    <div class="mb-4 p-3 rounded-xl bg-sky-50 border border-sky-200 text-xs text-sky-900 flex flex-wrap gap-4 justify-between">
      <span>📜 <strong>Certificado de Estudio:</strong> ${formatoCOP(valEstudio)}</span>
      <span>✅ <strong>Paz y Salvo:</strong> ${formatoCOP(valPaz)}</span>
      ${esDirectora ? `<button onclick="mostrarSeccion('alertas')" class="underline font-bold text-primary">Cambiar valores</button>` : ''}
    </div>
  ` + lista.map(e => {
    const reqEstudio = pagosCertificados.find(p => p.estudiante_id === e.id && p.tipo === 'estudio');
    const reqPaz = pagosCertificados.find(p => p.estudiante_id === e.id && p.tipo === 'pazysalvo');

    const botonCert = (tipo, label, valor, req) => {
      // Si ya está pagado -> Descargar
      if (req && req.estado === 'Pagado') {
        return `<button onclick="generarPdfCertificadoPagado('${e.nombre_completo.replace(/'/g,'')}','${e.nivel}','${tipo}')" class="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold">🖨️ Descargar ${label}</button>`;
      }
      // Si está pendiente de aprobación
      if (req && req.estado === 'Pendiente') {
        return esDirectora
          ? `<button onclick="aprobarPagoCertificado('${req.id}', ${valor}, '${e.id}', '${label}')" class="px-3 py-1.5 rounded-lg bg-amber-500 text-white text-xs font-bold">✓ Aprobar Pago ${label} (${formatoCOP(valor)})</button>`
          : `<span class="px-3 py-1.5 rounded-lg bg-amber-100 text-amber-800 text-xs font-bold">⏳ ${label}: Pago en revisión</span>`;
      }
      // Si aún no lo solicita
      return esDirectora
        ? `<button onclick="generarPdfCertificadoPagado('${e.nombre_completo.replace(/'/g,'')}','${e.nivel}','${tipo}')" class="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-xs font-bold">🖨️ Emitir ${label}</button>`
        : `<button onclick="solicitarYPagarCertificado('${e.id}','${tipo}',${valor},'${label}')" class="px-3 py-1.5 rounded-lg bg-primary text-white text-xs font-bold">💳 Pagar ${label} (${formatoCOP(valor)})</button>`;
    };

    return `
      <div class="py-3.5 flex flex-wrap justify-between items-center gap-3">
        <div>
          <p class="font-bold text-slate-800">${e.nombre_completo}</p>
          <p class="text-xs text-slate-500">${e.nivel} • Pensión: <strong>${e.estado_pago}</strong></p>
        </div>
        <div class="flex flex-wrap gap-2">
          ${botonCert('estudio', 'Cert. Estudio', valEstudio, reqEstudio)}
          ${botonCert('pazysalvo', 'Paz y Salvo', valPaz, reqPaz)}
        </div>
      </div>
    `;
  }).join('');
};

async function solicitarYPagarCertificado(estId, tipo, valor, label) {
  if (tipo === 'pazysalvo') {
    const est = estudiantes.find(x => x.id === estId);
    if (est && est.estado_pago !== 'Al día') {
      return mostrarToast('⚠️ Para solicitar Paz y Salvo debes estar al día en pensión.');
    }
  }

  // Registrar solicitud en estado Pendiente
  await db.from('kinder_certificados_pagos').insert([{
    jardin_id: jardinActual.id,
    estudiante_id: estId,
    tipo,
    valor,
    estado: 'Pendiente'
  }]);

  mostrarToast(`Solicitud de ${label} creada. Completa el pago para habilitar la descarga.`);
  await cargarPagosCertificados();

  // Redirigir a Wompi / PSE o QR configurado si el valor > 0
  if (valor > 0) {
    const pubKey = jardinActual?.wompi_public_key;
    if (pubKey) {
      const ref = `CERT-${tipo.toUpperCase()}-${estId.slice(0, 6)}-${Date.now()}`;
      window.open(`https://checkout.wompi.co/p/?public-key=${encodeURIComponent(pubKey)}&currency=COP&amount-in-cents=${valor * 100}&reference=${ref}`, '_blank');
    } else if (jardinActual?.pago_qr_url) {
      window.open(jardinActual.pago_qr_url, '_blank');
    }
  }
}

async function aprobarPagoCertificado(reqId, valor, estId, label) {
  await db.from('kinder_certificados_pagos').update({ estado: 'Pagado' }).eq('id', reqId);
  // También registra el ingreso en kinder_pagos para el Dashboard de la Directora
  await db.from('kinder_pagos').insert([{
    jardin_id: jardinActual.id,
    estudiante_id: estId,
    concepto: label,
    monto: valor,
    metodo_pago: 'Certificado',
    fecha_pago: hoyISO,
    mes_correspondiente: hoyISO.substring(0, 7)
  }]);
  mostrarToast(`✅ Pago de ${label} aprobado. El padre ya puede descargarlo.`);
  await recargarTodo();
}

function generarPdfCertificadoPagado(nombre, nivel, tipo) {
  const titulo = tipo === 'estudio' ? 'CERTIFICADO DE ESTUDIO' : 'CERTIFICADO DE PAZ Y SALVO';
  const cuerpo = tipo === 'estudio'
    ? `Certifica que el(la) estudiante <strong>${nombre}</strong> se encuentra debidamente matriculado(a) y cursando el grado <strong>${nivel}</strong> en nuestra institución durante el año lectivo vigente.`
    : `Certifica que el(la) estudiante <strong>${nombre}</strong> del grado <strong>${nivel}</strong> se encuentra a <strong>PAZ Y SALVO</strong> por todo concepto financiero con la institución a la fecha.`;

  const w = window.open('', '_blank', 'width=700,height=600');
  w.document.write(`
    <div style="font-family: Arial, sans-serif; padding: 45px; border: 3px solid #2563eb; border-radius: 16px; max-width: 600px; margin: 20px auto; color: #1e293b;">
      <div style="text-align: center; margin-bottom: 24px;">
        <h2 style="color: #2563eb; margin: 0;">Jardín Infantil Acuarela</h2>
        <p style="font-size: 12px; color: #64748b; margin: 4px 0 0 0;">Certificación Oficial</p>
      </div>
      <h3 style="text-align: center; letter-spacing: 1px; margin-bottom: 24px;">${titulo}</h3>
      <p style="line-height: 1.7; font-size: 15px;">${cuerpo}</p>
      <p style="font-size: 13px; color: #475569; margin-top: 30px;">Expedido el: <strong>${hoyISO}</strong></p>
      <div style="margin-top: 50px; border-top: 1px solid #94a3b8; width: 220px; padding-top: 6px; font-size: 12px;">
        <strong>Dirección General</strong><br>Jardín Infantil Acuarela
      </div>
      <div style="margin-top: 30px; text-align: center;">
        <button onclick="window.print()" style="padding: 10px 20px; background: #2563eb; color: white; border: none; border-radius: 8px; font-weight: bold; cursor: pointer;">🖨️ Imprimir / Guardar PDF</button>
      </div>
    </div>
  `);
}

// Cargar precios en Configuración y recargar pagos de certificados automáticamente
const _aplicarUIOrigCert = aplicarUI;
aplicarUI = function () {
  _aplicarUIOrigCert();
  const cEst = document.getElementById('cfgValorCertEstudio');
  const cPaz = document.getElementById('cfgValorCertPaz');
  if (cEst) cEst.value = jardinActual?.valor_cert_estudio ?? 15000;
  if (cPaz) cPaz.value = jardinActual?.valor_cert_pazysalvo ?? 10000;
};

const _guardarConfigOrigCert = guardarConfigAlertas;
guardarConfigAlertas = async function (e) {
  await _guardarConfigOrigCert(e);
  const vEst = Number(document.getElementById('cfgValorCertEstudio')?.value || 0);
  const vPaz = Number(document.getElementById('cfgValorCertPaz')?.value || 0);
  await db.from('kinder_jardines').update({ valor_cert_estudio: vEst, valor_cert_pazysalvo: vPaz }).eq('id', jardinActual.id);
  jardinActual.valor_cert_estudio = vEst;
  jardinActual.valor_cert_pazysalvo = vPaz;
  renderCertificados();
};

const _recargarTodoOrigCert = recargarTodo;
recargarTodo = async function () {
  await _recargarTodoOrigCert();
  await cargarPagosCertificados();
};
