// ==================== BLOQUE C: REPOSITORIO DOCENTE, PROYECTOS MENSUALES Y DRIVE ====================
let docsDocentes = [];
let proyectosMensuales = [];

// 1. REPOSITORIO DE HOJA DE VIDA Y CERTIFICACIONES (SOLO PDF)
async function cargarDocsDocentes() {
  let query = db.from('kinder_docentes_documentos')
    .select('*, kinder_usuarios(nombre_completo, email)')
    .order('fecha_subida', { ascending: false });

  // Si es maestra, solo ve sus propios documentos; la Directora ve el repositorio completo
  if (usuarioActual.rol === 'Docente') {
    query = query.eq('docente_id', usuarioActual.id);
  }

  const { data } = await query;
  docsDocentes = data || [];

  const cont = document.getElementById('listaDocsDocentes');
  if (!cont) return;

  cont.innerHTML = docsDocentes.length ? docsDocentes.map(d => `
    <div class="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex flex-wrap justify-between items-center gap-3">
      <div>
        <span class="px-2.5 py-0.5 rounded-full bg-sky-50 text-sky-700 text-[11px] font-bold">${d.tipo_documento}</span>
        <p class="font-bold text-slate-800 mt-1">📄 ${d.nombre_archivo}</p>
        <p class="text-xs text-slate-500">Docente: <strong>${d.kinder_usuarios?.nombre_completo || 'Docente'}</strong> • ${new Date(d.fecha_subida).toLocaleDateString('es-CO')}</p>
      </div>
      <a href="${d.url_archivo}" target="_blank" class="px-4 py-2 rounded-xl bg-primary text-white text-xs font-bold hover:opacity-95">Abrir PDF</a>
    </div>
  `).join('') : `<div class="bg-white p-6 rounded-2xl text-center text-slate-400">Sin hojas de vida o certificaciones cargadas.</div>`;
}

async function subirDocDocente(e) {
  e.preventDefault();
  const fileInput = document.getElementById('docDocentePdf');
  const file = fileInput.files[0];
  if (!validarSoloPDF(file)) { fileInput.value = ''; return; }

  const btn = document.getElementById('btnSubirDocDocente');
  btn.textContent = 'Subiendo PDF...'; btn.disabled = true;

  const url = await subirArchivoStorage(file, 'docentes-hv');
  if (url) {
    const { error } = await db.from('kinder_docentes_documentos').insert([{
      docente_id: usuarioActual.id,
      sede_id: usuarioActual.sede_id || null,
      tipo_documento: document.getElementById('docDocenteTipo').value,
      nombre_archivo: document.getElementById('docDocenteNombre').value.trim() || file.name,
      url_archivo: url
    }]);
    if (error) mostrarToast('Error: ' + error.message);
    else { e.target.reset(); mostrarToast('✅ Documento cargado al repositorio'); await cargarDocsDocentes(); }
  }
  btn.textContent = '📎 Subir al Repositorio'; btn.disabled = false;
}

// 2. PROYECTOS MENSUALES POR DIRECTORA DE CURSO (SOLO PDF)
async function cargarProyectosMensuales() {
  const { data } = await db.from('kinder_proyectos_mensuales')
    .select('*, kinder_usuarios(nombre_completo)')
    .order('created_at', { ascending: false });

  proyectosMensuales = (data || []).filter(p => usuarioActual.rol === 'Directora' || nivelPermitido(p.curso));

  const cont = document.getElementById('listaProyectosMensuales');
  if (!cont) return;

  cont.innerHTML = proyectosMensuales.length ? proyectosMensuales.map(p => `
    <div class="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex flex-wrap justify-between items-center gap-3">
      <div>
        <span class="px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 text-[11px] font-bold">${p.curso} • ${p.mes}</span>
        <p class="font-bold text-slate-800 mt-1">📘 ${p.titulo}</p>
        <p class="text-xs text-slate-500">Maestra: ${p.kinder_usuarios?.nombre_completo || 'Docente'}</p>
      </div>
      <a href="${p.url_archivo}" target="_blank" class="px-4 py-2 rounded-xl bg-sky-50 text-primary text-xs font-bold hover:bg-sky-100">Ver Proyecto PDF</a>
    </div>
  `).join('') : `<div class="bg-white p-6 rounded-2xl text-center text-slate-400">Sin proyectos mensuales cargados.</div>`;
}

async function subirProyectoMensual(e) {
  e.preventDefault();
  const fileInput = document.getElementById('proyArchivoPdf');
  const file = fileInput.files[0];
  if (!validarSoloPDF(file)) { fileInput.value = ''; return; }

  const btn = document.getElementById('btnSubirProyecto');
  btn.textContent = 'Subiendo PDF...'; btn.disabled = true;

  const url = await subirArchivoStorage(file, 'proyectos-mensuales');
  if (url) {
    const { error } = await db.from('kinder_proyectos_mensuales').insert([{
      docente_id: usuarioActual.id,
      sede_id: usuarioActual.sede_id || null,
      curso: document.getElementById('proyCurso').value,
      mes: document.getElementById('proyMes').value.trim(),
      titulo: document.getElementById('proyTitulo').value.trim(),
      url_archivo: url
    }]);
    if (error) mostrarToast('Error: ' + error.message);
    else { e.target.reset(); mostrarToast('✅ Proyecto mensual publicado'); await cargarProyectosMensuales(); }
  }
  btn.textContent = '📎 Publicar Proyecto PDF'; btn.disabled = false;
}

// 3. FOTOS Y VIDEOS DE MAESTRAS DIRECTO A GOOGLE DRIVE (SEPARADO POR SEDE)
function convertirArchivoABase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// Sobrescribe guardarAlbum para enviar fotos/videos a Google Drive y no llenar Supabase
async function guardarAlbum(e) {
  e.preventDefault();
  const file = document.getElementById('albArchivo').files[0];
  if (!file) return;

  mostrarToast('⏳ Subiendo foto/video al Google Drive del jardín...');
  try {
    const base64 = await convertirArchivoABase64(file);
    const sedeNombre = usuarioActual.sede_nombre || 'Construyendo sueños';

    const resp = await fetch(ACUARELA_CONFIG.APPS_SCRIPT_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        accion: 'subir_media_drive',
        sede: sedeNombre,
        nombreArchivo: `${Date.now()}_${file.name}`,
        mimeType: file.type,
        base64
      })
    });

    const dataDrive = await resp.json();
    if (!dataDrive.ok) throw new Error(dataDrive.error || 'No se pudo subir a Drive');

    const urlFinal = file.type.startsWith('video/') ? dataDrive.url : dataDrive.previewUrl;

    await db.from('kinder_album').insert([{
      jardin_id: jardinActual.id,
      titulo: document.getElementById('albTitulo').value.trim(),
      nivel: document.getElementById('albNivel').value,
      foto_url: urlFinal,
      descripcion: (file.type.startsWith('video/') ? '[VIDEO] ' : '') + document.getElementById('albDesc').value.trim(),
      fecha: hoyISO
    }]);

    e.target.reset();
    mostrarToast('✅ Archivo guardado en Google Drive (Sede: ' + sedeNombre + ')');
    await cargarAlbum();
  } catch (err) {
    mostrarToast('Error subiendo a Drive: ' + err.message);
  }
}
