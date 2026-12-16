// ==================== BLOQUE B: CERTIFICADOS E INFORMES CON CANDADO DE PAGO ====================
let informesPeriodo = [];

// 1. VALIDACIÓN ESTRICTA DE SOLO PDF
function validarSoloPDF(file) {
  if (!file) return false;
  const esPDF = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  if (!esPDF) {
    mostrarToast('⚠️ Solo se permiten archivos en formato .PDF');
    return false;
  }
  return true;
}

// 2. CARGAR Y RENDERIZAR INFORMES POR PERIODO (CON BLOQUEO POR MORA)
async function cargarInformesPeriodo() {
  const { data } = await db
    .from('kinder_informes_periodo')
    .select('*')
    .order('created_at', { ascending: false });
  informesPeriodo = data || [];

  const visibles = getEstudiantesVisibles();

  // Llenar selector de estudiantes para subir informe (Directora / Docente)
  const selEst = document.getElementById('infEstudianteId');
  if (selEst) {
    selEst.innerHTML = visibles
      .map(e => `<option value="${e.id}">${e.nombre_completo} (${e.nivel})</option>`)
      .join('');
  }

  const cont = document.getElementById('listaInformesPeriodo');
  if (!cont) return;

  if (!visibles.length) {
    cont.innerHTML = `<div class="bg-white p-6 rounded-2xl text-center text-slate-400">Sin estudiantes asignados.</div>`;
    return;
  }

  const idsVisibles = visibles.map(e => e.id);
  const lista = informesPeriodo.filter(inf => idsVisibles.includes(inf.estudiante_id));

  if (!lista.length) {
    cont.innerHTML = `<div class="bg-white p-6 rounded-2xl text-center text-slate-400">Aún no hay informes por periodo cargados.</div>`;
    return;
  }

  cont.innerHTML = lista.map(inf => {
    const est = estudiantes.find(e => e.id === inf.estudiante_id) || {};
    const alDia = est.estado_pago === 'Al día';
    const puedeDescargar = usuarioActual.rol !== 'Familiar' || alDia;

    return `
      <div class="bg-white p-4 rounded-2xl border ${alDia ? 'border-slate-200' : 'border-amber-300 bg-amber-50/30'} shadow-sm flex flex-wrap justify-between items-center gap-3">
        <div>
          <p class="font-bold text-slate-800">📄 ${inf.periodo} (${inf.anio}) — ${est.nombre_completo || 'Estudiante'}</p>
          <p class="text-xs text-slate-500">Curso: ${est.nivel || '—'} • Estado de cuenta: <strong class="${alDia ? 'text-emerald-600' : 'text-rose-600'}">${est.estado_pago || 'Pendiente'}</strong></p>
        </div>
        <div>
          ${puedeDescargar
            ? `<a href="${inf.url_pdf}" target="_blank" class="px-4 py-2 rounded-xl bg-primary text-white text-xs font-bold shadow-sm hover:opacity-95">⬇️ Descargar Informe PDF</a>`
            : `<span class="px-3 py-1.5 rounded-xl bg-rose-100 text-rose-700 text-xs font-bold">🔒 Disponible al estar al día en pagos</span>`
          }
        </div>
      </div>
    `;
  }).join('');
}

// 3. SUBIR INFORME POR PERIODO (SOLO PDF)
async function guardarInformePeriodo(e) {
  e.preventDefault();
  const fileInput = document.getElementById('infArchivoPdf');
  const file = fileInput.files[0];
  if (!validarSoloPDF(file)) {
    fileInput.value = '';
    return;
  }

  const btn = document.getElementById('btnSubirInforme');
  btn.textContent = 'Subiendo PDF...';
  btn.disabled = true;

  const estId = document.getElementById('infEstudianteId').value;
  const est = estudiantes.find(x => x.id === estId);
  const urlPdf = await subirArchivoStorage(file, 'informes-periodo');

  if (urlPdf) {
    const { error } = await db.from('kinder_informes_periodo').insert([{
      estudiante_id: estId,
      sede_id: est?.sede_id || null,
      periodo: document.getElementById('infPeriodo').value,
      anio: Number(document.getElementById('infAnio').value) || new Date().getFullYear(),
      url_pdf: urlPdf
    }]);
    if (error) {
      mostrarToast('Error guardando informe: ' + error.message);
    } else {
      e.target.reset();
      mostrarToast('✅ Informe PDF cargado correctamente');
      await cargarInformesPeriodo();
    }
  }

  btn.textContent = '📎 Subir Informe PDF';
  btn.disabled = false;
}

// 4. CERTIFICADO DE ESTUDIO Y PAZ Y SALVO (AMBOS BLOQUEADOS SI HAY MORA)
function imprimirCertificado(nombre, nivel, tipo, estadoPago) {
  if (estadoPago !== 'Al día') {
    return mostrarToast('🔒 Este certificado solo se habilita después de estar al día en pagos.');
  }

  const titulo = tipo === 'matricula' ? 'CERTIFICADO DE ESTUDIO' : 'CERTIFICADO DE PAZ Y SALVO';
  const cuerpo = tipo === 'matricula'
    ? `Certifica que el(la) estudiante <strong>${nombre}</strong> se encuentra debidamente matriculado(a) y cursando el grado <strong>${nivel}</strong> en nuestra institución durante el año lectivo vigente.`
    : `Certifica que el(la) estudiante <strong>${nombre}</strong> del grado <strong>${nivel}</strong> se encuentra a <strong>PAZ Y SALVO</strong> por todo concepto financiero con la institución a la fecha.`;

  const w = window.open('', '_blank', 'width=700,height=600');
  w.document.write(`
    <div style="font-family: 'Inter', sans-serif; padding: 45px; border: 3px solid #2563eb; border-radius: 16px; max-width: 600px; margin: 20px auto; color: #1e293b;">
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
