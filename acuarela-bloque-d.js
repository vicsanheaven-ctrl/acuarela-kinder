// ==================== BLOQUE D: SUPERADMIN (RESPALDO ZIP Y CIERRE ANUAL) ====================
let respaldoAnualDescargado = false;

// 1. MOSTRAR BOTÓN SUPERADMIN SOLO PARA TU CORREO
function verificarAccesoSuperadmin() {
  const btn = document.getElementById('btnMenuSuperadmin');
  if (!btn || !usuarioActual) return;
  const esSuper = usuarioActual.email.toLowerCase() === ACUARELA_CONFIG.SUPERADMIN_EMAIL.toLowerCase();
  btn.style.display = esSuper ? '' : 'none';
}

// 2. DESCARGAR RESPALDO COMPLETO EN .ZIP (EXCEL + TODOS LOS PDFs, SIN BORRAR NADA)
async function descargarRespaldoAnualZIP() {
  if (typeof JSZip === 'undefined') {
    return mostrarToast('⚠️ Falta la librería JSZip en index.html');
  }

  const btn = document.getElementById('btnDescargarZip');
  const estado = document.getElementById('estadoRespaldoZip');
  btn.disabled = true;
  btn.textContent = '⏳ Generando carpeta ZIP...';
  estado.textContent = 'Consultando tablas de Supabase...';

  try {
    const zip = new JSZip();
    const anio = new Date().getFullYear();

    // A) Consultar todas las tablas en modo solo lectura (SELECT)
    const [
      estRes, pagRes, gasRes, tarRes, segRes, asiRes,
      matRes, infRes, docRes, proRes, arcRes, cirRes
    ] = await Promise.all([
      db.from('kinder_estudiantes').select('*').eq('jardin_id', jardinActual.id),
      db.from('kinder_pagos').select('*').eq('jardin_id', jardinActual.id),
      db.from('kinder_gastos').select('*').eq('jardin_id', jardinActual.id),
      db.from('kinder_tarifas_estudiante').select('*'),
      db.from('kinder_seguimientos').select('*').eq('jardin_id', jardinActual.id),
      db.from('kinder_asistencia').select('*').eq('jardin_id', jardinActual.id),
      db.from('kinder_documentos_matricula').select('*').eq('jardin_id', jardinActual.id),
      db.from('kinder_informes_periodo').select('*'),
      db.from('kinder_docentes_documentos').select('*'),
      db.from('kinder_proyectos_mensuales').select('*'),
      db.from('kinder_archivos').select('*').eq('jardin_id', jardinActual.id),
      db.from('kinder_circulares').select('*').eq('jardin_id', jardinActual.id)
    ]);

    // B) Crear libro Excel multi-hoja con toda la información tabular
    estado.textContent = 'Generando archivo Excel consolidado...';
    const wb = XLSX.utils.book_new();
    const hojas = [
      { nombre: 'Estudiantes', datos: estRes.data || [] },
      { nombre: 'Pagos', datos: pagRes.data || [] },
      { nombre: 'Gastos', datos: gasRes.data || [] },
      { nombre: 'Tarifas_Alumnos', datos: tarRes.data || [] },
      { nombre: 'Seguimientos', datos: segRes.data || [] },
      { nombre: 'Asistencia', datos: asiRes.data || [] }
    ];

    hojas.forEach(h => {
      const ws = XLSX.utils.json_to_sheet(h.datos.length ? h.datos : [{ Info: 'Sin registros' }]);
      XLSX.utils.book_append_sheet(wb, ws, h.nombre);
    });

    const excelBuffer = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    zip.file(`01_Excel_Consolidado/Acuarela_Datos_${anio}.xlsx`, excelBuffer);

    // C) Recolectar y descargar todos los PDFs organizados por carpeta
    const listaArchivos = [
      ...(matRes.data || []).map(x => ({ carpeta: '02_PDFs_Matriculas', nombre: `${x.tipo_documento}_${x.id.slice(0,6)}.pdf`, url: x.archivo_url })),
      ...(infRes.data || []).map(x => ({ carpeta: '03_PDFs_Informes_Periodo', nombre: `${x.periodo}_${x.anio}_${x.id.slice(0,6)}.pdf`, url: x.url_pdf })),
      ...(docRes.data || []).map(x => ({ carpeta: '04_PDFs_Docentes_HV', nombre: `${x.tipo_documento}_${x.nombre_archivo}`, url: x.url_archivo })),
      ...(proRes.data || []).map(x => ({ carpeta: '05_PDFs_Proyectos_Mensuales', nombre: `${x.curso}_${x.mes}_${x.titulo}.pdf`, url: x.url_archivo })),
      ...(arcRes.data || []).map(x => ({ carpeta: '06_PDFs_Generales_Circulares', nombre: `${x.titulo}.pdf`, url: x.enlace_url })),
      ...(cirRes.data || []).filter(x => x.pdf_url).map(x => ({ carpeta: '06_PDFs_Generales_Circulares', nombre: `Circular_${x.titulo}.pdf`, url: x.pdf_url }))
    ].filter(a => a.url);

    let descargados = 0;
    for (const item of listaArchivos) {
      try {
        estado.textContent = `Empaquetando PDF ${descargados + 1} de ${listaArchivos.length}...`;
        const resp = await fetch(item.url);
        if (resp.ok) {
          const blob = await resp.blob();
          const nombreLimpio = item.nombre.replace(/[^a-zA-Z0-9._-]/g, '_');
          zip.file(`${item.carpeta}/${nombreLimpio}`, blob);
          descargados++;
        }
      } catch (err) {
        console.warn('No se pudo descargar archivo:', item.url);
      }
    }

    // D) Generar y descargar el archivo .ZIP final
    estado.textContent = 'Comprimiendo carpeta final (.ZIP)...';
    const contenidoZip = await zip.generateAsync({ type: 'blob' });
    const enlace = document.createElement('a');
    enlace.href = URL.createObjectURL(contenidoZip);
    enlace.download = `Respaldo_Completo_Acuarela_${anio}.zip`;
    enlace.click();

    respaldoAnualDescargado = true;
    const btnCierre = document.getElementById('btnEjecutarCierre');
    if (btnCierre) btnCierre.disabled = false;

    estado.textContent = `✅ Respaldo descargado (${descargados} PDFs + Excel completo). Tus datos siguen intactos.`;
    mostrarToast('✅ Respaldo ZIP descargado con éxito');
  } catch (err) {
    estado.textContent = '❌ Error generando respaldo: ' + err.message;
    mostrarToast('Error en respaldo: ' + err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = '📦 1. Descargar Respaldo Completo (.ZIP)';
  }
}

// 3. REINICIO DE AÑO ESCOLAR (BORRA MOVIMIENTOS, CONSERVA ALUMNOS Y USUARIOS)
async function ejecutarCierreAnual() {
  if (!respaldoAnualDescargado) {
    return mostrarToast('⚠️ Primero debes descargar el respaldo ZIP completo.');
  }

  const confirmacion = prompt(
    '⚠️ ATENCIÓN: Esto limpiará pagos, gastos, asistencia, mensajes, seguimientos, circulares, proyectos e informes del año actual.\n\n' +
    '✅ SE CONSERVAN INTACTOS: Alumnos, Acudientes, Maestras y Sedes (solo pasarán a estado pendiente de renovación).\n\n' +
    'Escribe exactamente CERRAR AÑO para confirmar:'
  );

  if (confirmacion !== 'CERRAR AÑO') {
    return mostrarToast('Cierre cancelado. No se borró nada.');
  }

  mostrarToast('⏳ Ejecutando limpieza de cierre anual...');
  try {
    // Borrar tablas transaccionales del año que termina
    await Promise.all([
      db.from('kinder_pagos').delete().eq('jardin_id', jardinActual.id),
      db.from('kinder_gastos').delete().eq('jardin_id', jardinActual.id),
      db.from('kinder_asistencia').delete().eq('jardin_id', jardinActual.id),
      db.from('kinder_mensajes').delete().eq('jardin_id', jardinActual.id),
      db.from('kinder_seguimientos').delete().eq('jardin_id', jardinActual.id),
      db.from('kinder_circulares').delete().eq('jardin_id', jardinActual.id),
      db.from('kinder_documentos_matricula').delete().eq('jardin_id', jardinActual.id),
      db.from('kinder_proyectos_mensuales').delete().not('id', 'is', null),
      db.from('kinder_informes_periodo').delete().not('id', 'is', null)
    ]);

    // Conservar alumnos, solo reiniciar banderas de renovación para el nuevo año
    await db.from('kinder_estudiantes')
      .update({ estado_pago: 'Pendiente', matricula_completa: false, datos_actualizados: false })
      .eq('jardin_id', jardinActual.id);

    mostrarToast('✅ Año escolar reiniciado. Alumnos listos para actualización.');
    await recargarTodo();
  } catch (err) {
    mostrarToast('Error en cierre anual: ' + err.message);
  }
}
