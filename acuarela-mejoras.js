// ==================== MEJORAS INTEGRALES ACUARELA ====================

// 1. VALIDACIÓN GLOBAL: SOLO .PDF EN TODO EXCEPTO EVIDENCIAS (ÁLBUM)
const _subirArchivoStorageOriginal = subirArchivoStorage;
subirArchivoStorage = async function (file, carpeta) {
  if (!file) return null;
  const esPDF = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  if (carpeta !== 'album' && !esPDF) {
    mostrarToast('⚠️ Solo se permiten archivos en formato .PDF en esta sección.');
    return null;
  }
  return await _subirArchivoStorageOriginal(file, carpeta);
};

// 2. CIRCULARES Y ACTIVIDADES DE MAESTRAS: SOLO PARA SUS CURSOS (NUNCA TODO EL JARDÍN)
llenarSelectsCursosDocente = function () {
  const cursos = usuarioActual.rol === 'Docente' ? getCursosDocente() : TODOS_CURSOS;
  document.querySelectorAll('.select-curso-docente').forEach(sel => {
    const incluyeTodos = sel.id !== 'estNivel';
    let html = '';
    if (incluyeTodos && usuarioActual.rol === 'Directora') {
      html += `<option value="Todos">Todos los cursos del jardín</option>`;
    } else if (incluyeTodos && usuarioActual.rol === 'Docente' && cursos.length > 1) {
      html += `<option value="${cursos.join(', ')}">Solo mis cursos (${cursos.join(', ')})</option>`;
    }
    html += cursos.map(c => `<option value="${c}">${c}</option>`).join('');
    sel.innerHTML = html;
  });
};

// 3. ACCESO DIRECTO A CERTIFICADOS EN EL MENÚ PARA PADRES
function abrirCertificadosDirecto() {
  mostrarSeccion('familia');
  mostrarSubtab('certificados');
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
  document.querySelector('.nav-btn[data-sec="certificados-directo"]')?.classList.add('active');
}

// 4. MENSAJERÍA: BUSCAR POR ALUMNO -> TRAE AMBOS PADRES + RESPONDER BLOQUEADO + COPIA DIRECTORA
function llenarDatalistEstudiantesMsg() {
  const dl = document.getElementById('datalistEstudiantesMsg');
  if (!dl) return;
  const vis = getEstudiantesVisibles();
  dl.innerHTML = vis.map(e => `<option value="${e.nombre_completo}">${e.nivel} — ${e.acudiente_nombre}</option>`).join('');
}

function autocompletarAcudientesPorAlumno(nombreEscrito) {
  const inputEmail = document.getElementById('msgEmailDest');
  const infoBox = document.getElementById('infoAcudientesMsg');
  if (!inputEmail || inputEmail.readOnly) return;

  const est = estudiantes.find(e => e.nombre_completo.toLowerCase() === nombreEscrito.trim().toLowerCase());
  if (!est) {
    if (infoBox) infoBox.textContent = '';
    return;
  }

  const correos = [...new Set([est.acudiente_email, est.email_acudiente, est.email_acudiente_2].filter(Boolean))];
  inputEmail.value = correos.join(', ');
  if (infoBox) {
    infoBox.textContent = correos.length
      ? `✅ Acudiente(s) encontrados (${est.acudiente_nombre}): ${correos.join(' y ')}`
      : `⚠️ ${est.nombre_completo} no tiene correos registrados.`;
  }
}

function desbloquearFormMensaje() {
  const inputEmail = document.getElementById('msgEmailDest');
  const inputExtra = document.getElementById('msgEmailExtra');
  const infoBox = document.getElementById('infoAcudientesMsg');
  if (inputEmail) {
    inputEmail.readOnly = false;
    inputEmail.value = '';
    inputEmail.classList.remove('bg-slate-100', 'text-slate-500', 'cursor-not-allowed');
  }
  if (inputExtra) inputExtra.value = '';
  if (infoBox) infoBox.textContent = '';
  document.getElementById('msgEstudiante').value = '';
  document.getElementById('msgAsunto').value = '';
  document.getElementById('msgContenido').value = '';
}

responderMensajePorIndice = function (idx) {
  const m = mensajes[idx];
  if (!m) return;
  let rolDest = m.remitente_rol === 'Padre' ? 'Familiar' : m.remitente_rol;
  if (!['Directora', 'Docente', 'Familiar', 'Todos'].includes(rolDest)) rolDest = 'Familiar';

  document.getElementById('msgDestinatario').value = rolDest;
  const inputEmail = document.getElementById('msgEmailDest');
  inputEmail.value = m.remitente_email || '';
  inputEmail.readOnly = true;
  inputEmail.classList.add('bg-slate-100', 'text-slate-500', 'cursor-not-allowed');

  const infoBox = document.getElementById('infoAcudientesMsg');
  if (infoBox) infoBox.textContent = '🔒 Respondiendo a este correo (bloqueado). Usa el campo "Correo adicional" si deseas copiar a alguien más.';

  document.getElementById('msgEstudiante').value = m.estudiante_nombre || 'General';
  document.getElementById('msgAsunto').value = m.asunto.startsWith('Re:') ? m.asunto : 'Re: ' + m.asunto;
  document.getElementById('msgContenido').focus();
  document.getElementById('formMensaje').scrollIntoView({ behavior: 'smooth' });
};

enviarMensaje = async function (e) {
  e.preventDefault();
  const baseEmails = document.getElementById('msgEmailDest').value.split(',').map(x => x.trim()).filter(Boolean);
  const extraEmails = (document.getElementById('msgEmailExtra')?.value || '').split(',').map(x => x.trim()).filter(Boolean);
  const todosDestinatarios = [...new Set([...baseEmails, ...extraEmails])];

  const asunto = document.getElementById('msgAsunto').value.trim();
  const contenido = document.getElementById('msgContenido').value.trim();
  const estNombre = document.getElementById('msgEstudiante').value.trim() || 'General';

  await db.from('kinder_mensajes').insert([{
    jardin_id: jardinActual.id,
    remitente_rol: usuarioActual.rol,
    remitente_nombre: usuarioActual.nombre_completo,
    remitente_email: usuarioActual.email,
    destinatario_rol: document.getElementById('msgDestinatario').value,
    destinatario_email: todosDestinatarios.join(', '),
    estudiante_nombre: estNombre,
    asunto,
    contenido
  }]);

  // Enviar por Google Apps Script con copia automática a la Directora
  if (todosDestinatarios.length && typeof ACUARELA_CONFIG !== 'undefined') {
    try {
      await fetch(ACUARELA_CONFIG.APPS_SCRIPT_URL, {
        method: 'POST',
        mode: 'no-cors',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          accion: 'enviar_correo',
          destinatarios: todosDestinatarios,
          sede: usuarioActual.sede_nombre || 'Jardín Infantil Acuarela',
          remitente_nombre: usuarioActual.nombre_completo,
          remitente_rol: usuarioActual.rol,
          remitente_email: usuarioActual.email,
          estudiante: estNombre,
          asunto,
          mensaje: contenido
        })
      });
    } catch (err) { console.warn(err); }
  }

  desbloquearFormMensaje();
  mostrarToast('✅ Mensaje enviado (con copia a Dirección)');
  await recargarTodo();
};

// 5. FORMULARIO DE INFORME POR PERIODO PARA MAESTRAS + GENERACIÓN PDF CON CANDADO DE PAGO
guardarInformePeriodo = async function (e) {
  e.preventDefault();
  const fileInput = document.getElementById('infArchivoPdf');
  const file = fileInput?.files?.[0];
  let urlPdf = null;

  if (file) {
    if (!validarSoloPDF(file)) { fileInput.value = ''; return; }
    urlPdf = await subirArchivoStorage(file, 'informes-periodo');
  }

  const btn = document.getElementById('btnSubirInforme');
  btn.textContent = 'Guardando...'; btn.disabled = true;

  const estId = document.getElementById('infEstudianteId').value;
  const est = estudiantes.find(x => x.id === estId);

  const datosFormulario = {
    cognitiva: document.getElementById('infCognitiva')?.value.trim() || '',
    comunicativa: document.getElementById('infComunicativa')?.value.trim() || '',
    socioafectiva: document.getElementById('infSocioafectiva')?.value.trim() || '',
    corporal: document.getElementById('infCorporal')?.value.trim() || '',
    docente: usuarioActual.nombre_completo
  };
  const observaciones = document.getElementById('infObservaciones')?.value.trim() || '';

  const { error } = await db.from('kinder_informes_periodo').insert([{
    estudiante_id: estId,
    sede_id: est?.sede_id || null,
    periodo: document.getElementById('infPeriodo').value,
    anio: Number(document.getElementById('infAnio').value) || new Date().getFullYear(),
    url_pdf: urlPdf,
    datos_formulario: datosFormulario,
    observaciones
  }]);

  if (error) mostrarToast('Error guardando informe: ' + error.message);
  else {
    e.target.reset();
    mostrarToast('✅ Informe de periodo guardado correctamente');
    await cargarInformesPeriodo();
  }
  btn.textContent = '💾 Guardar Informe del Periodo'; btn.disabled = false;
};

cargarInformesPeriodo = async function () {
  const { data } = await db.from('kinder_informes_periodo').select('*').order('created_at', { ascending: false });
  informesPeriodo = data || [];
  const visibles = getEstudiantesVisibles();

  const selEst = document.getElementById('infEstudianteId');
  if (selEst) selEst.innerHTML = visibles.map(e => `<option value="${e.id}">${e.nombre_completo} (${e.nivel})</option>`).join('');

  const cont = document.getElementById('listaInformesPeriodo');
  if (!cont) return;

  const idsVisibles = visibles.map(e => e.id);
  const lista = informesPeriodo.filter(inf => idsVisibles.includes(inf.estudiante_id));

  if (!lista.length) {
    cont.innerHTML = `<div class="bg-white p-6 rounded-2xl text-center text-slate-400">Aún no hay informes por periodo registrados.</div>`;
    return;
  }

  cont.innerHTML = lista.map(inf => {
    const est = estudiantes.find(e => e.id === inf.estudiante_id) || {};
    const alDia = est.estado_pago === 'Al día';
    const puedeDescargar = usuarioActual.rol !== 'Familiar' || alDia;

    return `
      <div class="bg-white p-4 rounded-2xl border ${alDia ? 'border-slate-200' : 'border-amber-300 bg-amber-50/30'} shadow-sm flex flex-wrap justify-between items-center gap-3">
        <div>
          <p class="font-bold text-slate-800">📑 ${inf.periodo} (${inf.anio}) — ${est.nombre_completo || 'Estudiante'}</p>
          <p class="text-xs text-slate-500">Curso: ${est.nivel || '—'} • Pago: <strong class="${alDia ? 'text-emerald-600' : 'text-rose-600'}">${est.estado_pago || 'Pendiente'}</strong></p>
          ${inf.observaciones ? `<p class="text-xs text-slate-600 mt-1 line-clamp-2"><strong>Obs:</strong> ${inf.observaciones}</p>` : ''}
        </div>
        <div class="flex flex-wrap gap-2">
          ${puedeDescargar ? `
            ${inf.datos_formulario ? `<button onclick="imprimirInformeFormulario('${inf.id}')" class="px-4 py-2 rounded-xl bg-primary text-white text-xs font-bold">🖨️ Descargar Informe PDF</button>` : ''}
            ${inf.url_pdf ? `<a href="${inf.url_pdf}" target="_blank" class="px-4 py-2 rounded-xl bg-sky-50 text-primary text-xs font-bold">📄 Ver PDF Adjunto</a>` : ''}
          ` : `<span class="px-3 py-1.5 rounded-xl bg-rose-100 text-rose-700 text-xs font-bold">🔒 Disponible al estar al día en pagos</span>`}
        </div>
      </div>
    `;
  }).join('');
};

function imprimirInformeFormulario(infId) {
  const inf = informesPeriodo.find(x => x.id === infId);
  if (!inf) return;
  const est = estudiantes.find(e => e.id === inf.estudiante_id) || {};
  const d = inf.datos_formulario || {};

  const w = window.open('', '_blank', 'width=750,height=700');
  w.document.write(`
    <div style="font-family: Arial, sans-serif; padding: 40px; max-width: 680px; margin: 0 auto; color: #1e293b; border: 2px solid #2563eb; border-radius: 14px;">
      <div style="text-align: center; border-bottom: 2px solid #e2e8f0; padding-bottom: 14px; margin-bottom: 20px;">
        <h2 style="color: #2563eb; margin: 0;">Jardín Infantil Acuarela</h2>
        <h3 style="margin: 6px 0 0 0;">INFORME PEDAGÓGICO — ${inf.periodo} (${inf.anio})</h3>
      </div>
      <p><strong>Estudiante:</strong> ${est.nombre_completo || '—'} &nbsp;|&nbsp; <strong>Curso:</strong> ${est.nivel || '—'}</p>
      <p><strong>Maestra:</strong> ${d.docente || '—'} &nbsp;|&nbsp; <strong>Fecha:</strong> ${new Date(inf.created_at).toLocaleDateString('es-CO')}</p>
      <hr style="margin: 16px 0; border: none; border-top: 1px solid #cbd5e1;">
      ${d.cognitiva ? `<p><strong>🔹 Dimensión Cognitiva:</strong><br>${d.cognitiva}</p>` : ''}
      ${d.comunicativa ? `<p><strong>🔹 Dimensión Comunicativa:</strong><br>${d.comunicativa}</p>` : ''}
      ${d.socioafectiva ? `<p><strong>🔹 Dimensión Socioafectiva:</strong><br>${d.socioafectiva}</p>` : ''}
      ${d.corporal ? `<p><strong>🔹 Dimensión Corporal / Motriz:</strong><br>${d.corporal}</p>` : ''}
      <div style="background: #f8fafc; padding: 14px; border-radius: 8px; border: 1px solid #cbd5e1; margin-top: 16px;">
        <strong>📝 Observaciones Generales:</strong>
        <p style="margin: 6px 0 0 0; white-space: pre-line;">${inf.observaciones || 'Sin observaciones adicionales.'}</p>
      </div>
      <div style="margin-top: 40px; text-align: center;">
        <button onclick="window.print()" style="padding: 10px 22px; background: #2563eb; color: #fff; border: none; border-radius: 8px; font-weight: bold; cursor: pointer;">🖨️ Imprimir / Guardar como PDF</button>
      </div>
    </div>
  `);
}

// Actualizar datalist de mensajería automáticamente cuando cargan estudiantes
const _cargarEstudiantesOriginal = cargarEstudiantes;
cargarEstudiantes = async function () {
  await _cargarEstudiantesOriginal();
  llenarDatalistEstudiantesMsg();
};
