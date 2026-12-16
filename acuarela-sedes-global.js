// ==================== CONTROL GLOBAL MULTI-SEDE (DIRECTORA) + FIRMAS POR SEDE ====================
let listaSedesAcuarela = [];
let sedeGlobalActiva = 'TODAS'; // 'TODAS' o UUID de una sede específica

// 1. CARGAR LAS 2 SEDES Y PINTAR LOS BOTONES DE FILTRO ARRIBA (SOLO DIRECTORA)
async function inicializarControlSedesGlobal() {
  const { data } = await db.from('kinder_sedes').select('*').eq('activa', true).order('created_at');
  listaSedesAcuarela = data || [];

  // Llenar selector de sede en formulario de Alumnos y Dashboard
  const selEst = document.getElementById('estSede');
  if (selEst) {
    selEst.innerHTML = listaSedesAcuarela.map(s => `<option value="${s.id}">${s.nombre}</option>`).join('');
  }
  const selDash = document.getElementById('filtro-sede');
  if (selDash) {
    selDash.innerHTML = `<option value="TODAS">🏫 Ambas Sedes</option>` +
      listaSedesAcuarela.map(s => `<option value="${s.id}">${s.nombre}</option>`).join('');
  }

  // Llenar selector de sede para subir Firma y QR independientes en Configuración
  const selCfgSede = document.getElementById('cfgSedeFirmaSelect');
  if (selCfgSede) {
    selCfgSede.innerHTML = listaSedesAcuarela.map(s => `<option value="${s.id}">${s.nombre}</option>`).join('');
  }

  // Mostrar barra de botones de sede arriba SOLO para la Directora
  const barra = document.getElementById('barraSelectorSedesDirectora');
  if (!barra) return;
  if (usuarioActual?.rol === 'Directora') {
    barra.classList.remove('hidden');
    renderBotonesSedeDirectora();
  } else {
    barra.classList.add('hidden');
  }
}

function renderBotonesSedeDirectora() {
  const barra = document.getElementById('barraSelectorSedesDirectora');
  if (!barra) return;
  const btnCls = (activo) => activo
    ? 'px-3 py-1.5 rounded-xl bg-primary text-white text-xs font-bold shadow-sm'
    : 'px-3 py-1.5 rounded-xl bg-white border border-slate-300 text-slate-700 text-xs font-bold hover:bg-slate-50';

  barra.innerHTML = `
    <span class="text-xs font-bold text-slate-500 mr-1">🏫 Sede activa:</span>
    <button onclick="cambiarSedeGlobal('TODAS')" class="${btnCls(sedeGlobalActiva === 'TODAS')}">Ambas Sedes</button>
    ${listaSedesAcuarela.map(s => `
      <button onclick="cambiarSedeGlobal('${s.id}')" class="${btnCls(sedeGlobalActiva === s.id)}">${s.nombre}</button>
    `).join('')}
  `;
}

// 2. AL HACER CLIC EN UNA SEDE, SE FILTRA TODA LA APP Y CAMBIA EL LOGO DEL ENCABEZADO
function cambiarSedeGlobal(sedeId) {
  sedeGlobalActiva = sedeId;
  renderBotonesSedeDirectora();

  // Sincronizar con el filtro del Dashboard
  const selDash = document.getElementById('filtro-sede');
  if (selDash) selDash.value = sedeId;

  // Actualizar logo y subtítulo del menú lateral según la sede elegida
  const sedeObj = listaSedesAcuarela.find(s => s.id === sedeId);
  const imgHeader = document.getElementById('logo-jardin-header');
  const txtSede = document.getElementById('nombre-sede-header');
  if (sedeObj) {
    if (imgHeader && sedeObj.logo_url) imgHeader.src = './' + sedeObj.logo_url;
    if (txtSede) txtSede.textContent = sedeObj.nombre;
  } else {
    if (txtSede) txtSede.textContent = 'Ambas Sedes';
  }

  // Recargar todas las vistas con el filtro de la sede activa
  recargarTodo();
}

// 3. FILTRAR ESTUDIANTES VISIBLES POR LA SEDE ACTIVA EN TODA LA PLATAFORMA
const _getEstVisOrigSede = getEstudiantesVisibles;
getEstudiantesVisibles = function () {
  const base = _getEstVisOrigSede();
  if (usuarioActual?.rol === 'Directora' && sedeGlobalActiva !== 'TODAS') {
    return base.filter(e => e.sede_id === sedeGlobalActiva);
  }
  return base;
};

// 4. SUBIR FIRMA Y QR INDEPENDIENTE POR CADA SEDE
async function subirFirmaPorSede(e) {
  const file = e.target.files[0];
  const sedeId = document.getElementById('cfgSedeFirmaSelect')?.value;
  if (!file || !sedeId) return;
  mostrarToast('⏳ Subiendo firma para la sede seleccionada...');
  const ruta = `branding/firma_${sedeId}_${Date.now()}.png`;
  const { error } = await db.storage.from('kinder-archivos').upload(ruta, file, { upsert: true });
  if (error) return mostrarToast('Error: ' + error.message);
  const url = db.storage.from('kinder-archivos').getPublicUrl(ruta).data.publicUrl;
  await db.from('kinder_sedes').update({ firma_directora_url: url }).eq('id', sedeId);
  await inicializarControlSedesGlobal();
  mostrarToast('✅ Firma guardada exclusivamente para esa sede.');
}

async function subirQRPorSede(e) {
  const file = e.target.files[0];
  const sedeId = document.getElementById('cfgSedeFirmaSelect')?.value;
  if (!file || !sedeId) return;
  mostrarToast('⏳ Subiendo QR Bancolombia para la sede seleccionada...');
  const ruta = `branding/qr_${sedeId}_${Date.now()}.png`;
  const { error } = await db.storage.from('kinder-archivos').upload(ruta, file, { upsert: true });
  if (error) return mostrarToast('Error: ' + error.message);
  const url = db.storage.from('kinder-archivos').getPublicUrl(ruta).data.publicUrl;
  await db.from('kinder_sedes').update({ qr_bancolombia_img_url: url }).eq('id', sedeId);
  await inicializarControlSedesGlobal();
  mostrarToast('✅ QR Bancolombia guardado exclusivamente para esa sede.');
}

// 5. CERTIFICADOS CON LOGO, NOMBRE Y FIRMA PROPIA DE LA SEDE DEL ALUMNO
generarPdfCertificadoPagado = function (nombre, nivel, tipo, sedeNombreParam, codigoVerificacion) {
  const est = estudiantes.find(x => x.nombre_completo.toLowerCase() === nombre.toLowerCase()) || {};
  const sedeObj = listaSedesAcuarela.find(s => s.id === est.sede_id) || listaSedesAcuarela[0] || {};
  const sedeNombre = sedeObj.nombre || sedeNombreParam || 'Construyendo Sueños';
  const logoSede = sedeObj.logo_url ? ('./' + sedeObj.logo_url) : './logo-sede-1.png';
  const firmaUrl = sedeObj.firma_directora_url || jardinActual?.firma_directora_url || '';

  const fechaLarga = new Date().toLocaleDateString('es-CO', { year: 'numeric', month: 'long', day: 'numeric' });
  const titulo = tipo === 'estudio' ? 'CERTIFICADO DE ESTUDIO' : 'CERTIFICADO DE PAZ Y SALVO';
  const firmaHtml = firmaUrl
    ? `<img src="${firmaUrl}" alt="Firma" style="height:62px; object-fit:contain; margin-bottom:4px;">`
    : `<div style="height:45px;"></div>`;

  const cuerpo = tipo === 'estudio'
    ? `Que el(la) estudiante <strong>${nombre.toUpperCase()}</strong> se encuentra debidamente matriculado(a) y cursando actualmente el nivel <strong>${nivel}</strong> en el <strong>Jardín Infantil Acuarela — Sede ${sedeNombre}</strong> durante el año lectivo vigente.`
    : `Que el(la) estudiante <strong>${nombre.toUpperCase()}</strong>, perteneciente al nivel <strong>${nivel}</strong> del <strong>Jardín Infantil Acuarela — Sede ${sedeNombre}</strong>, se encuentra a <strong>PAZ Y SALVO</strong> por todo concepto financiero a la fecha.`;

  const w = window.open('', '_blank', 'width=760,height=700');
  w.document.write(`
    <div style="font-family: 'Georgia', serif; padding: 48px; border: 2px solid #2553A6; border-radius: 10px; max-width: 650px; margin: 20px auto; color: #0f172a;">
      <div style="text-align: center; border-bottom: 2px solid #2553A6; padding-bottom: 14px; margin-bottom: 26px;">
        <img src="${logoSede}" alt="Logo Sede" style="height: 85px; object-fit: contain; margin-bottom: 6px;">
        <h2 style="color: #2553A6; margin: 0; font-family: Arial, sans-serif;">JARDÍN INFANTIL ACUARELA</h2>
        <p style="font-size: 13px; color: #475569; margin: 4px 0 0 0; font-family: Arial, sans-serif; font-weight: bold;">Sede: ${sedeNombre}</p>
      </div>
      <h3 style="text-align: center; font-family: Arial, sans-serif; letter-spacing: 1.5px; margin-bottom: 22px;">${titulo}</h3>
      <p style="text-align: center; font-weight: bold; font-family: Arial, sans-serif; font-size: 13px; margin-bottom: 18px;">LA DIRECCIÓN GENERAL CERTIFICA:</p>
      <p style="line-height: 1.9; font-size: 15px; text-align: justify;">${cuerpo}</p>
      <p style="line-height: 1.8; font-size: 14px; margin-top: 22px;">Se expide en la ciudad de Bogotá D.C., el <strong>${fechaLarga}</strong>.</p>
      <div style="margin-top: 40px; display: flex; justify-content: space-between; align-items: flex-end;">
        <div style="width: 240px; font-size: 12px; font-family: Arial, sans-serif;">
          ${firmaHtml}
          <div style="border-top: 1px solid #334155; padding-top: 6px;">
            <strong>Dirección General</strong><br>Sede ${sedeNombre}
          </div>
        </div>
        <div style="text-align: right; font-size: 10px; color: #64748b; font-family: monospace;">
          Código verificación:<br><strong>ACU-${codigoVerificacion}</strong>
        </div>
      </div>
      <div style="margin-top: 28px; text-align: center;">
        <button onclick="window.print()" style="padding: 10px 24px; background: #2553A6; color: white; border: none; border-radius: 8px; font-weight: bold; font-family: Arial, sans-serif; cursor: pointer;">🖨️ Imprimir / Guardar PDF</button>
      </div>
    </div>
  `);
};

// Hook al iniciar sesión para activar la barra global de sedes
const _aplicarUIOrigSede = aplicarUI;
aplicarUI = function () {
  _aplicarUIOrigSede();
  inicializarControlSedesGlobal();
};
