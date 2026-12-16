// ================= 1. CONFIGURACIÓN GLOBAL =================
const ACUARELA_CONFIG = {
  APPS_SCRIPT_URL: "https://script.google.com/macros/s/AKfycbzO2Vx8A4xdPzuBCc_Ykh9B6DAGjFLTBPTdI1KuORYBP6uzsQOVT7_7oPP_aGwq-vEK/exec",
  SUPERADMIN_EMAIL: "vicsanheaven@gmail.com",
  SEDE_ACTIVA_ID: "TODAS" // 'TODAS' o UUID de la sede seleccionada por Directora/Superadmin
};

// ================= 2. LOGIN GOOGLE ATADO A SEDE Y 2 PADRES =================
// Llama a esta función justo después de que Supabase Auth devuelva el usuario de Google
async function resolverPerfilAcuarela(emailGoogle) {
  const email = emailGoogle.trim().toLowerCase();

  // A) Verificar si eres tú (Superadministrador)
  if (email === ACUARELA_CONFIG.SUPERADMIN_EMAIL) {
    const { data: sedes } = await supabase.from('kinder_sedes').select('*').eq('activa', true);
    return { rol: 'superadmin', email, sedes, sede_id: 'TODAS', logo_url: 'logo-sede-1.png' };
  }

  // B) Verificar si es Directora o Maestra en kinder_usuarios
  const { data: usuario } = await supabase
    .from('kinder_usuarios')
    .select('*, kinder_sedes(*)')
    .ilike('email', email)
    .maybeSingle();

  if (usuario) {
    const { data: sedes } = await supabase.from('kinder_sedes').select('*').eq('activa', true);
    return {
      rol: usuario.rol, // 'directora' o 'docente'
      usuario,
      sede_id: usuario.rol === 'directora' ? 'TODAS' : usuario.sede_id,
      sede_nombre: usuario.kinder_sedes?.nombre || 'Ambas Sedes',
      logo_url: usuario.kinder_sedes?.logo_url || 'logo-sede-1.png',
      sedes
    };
  }

  // C) Verificar si es Papá o Mamá (busca en ambos correos del estudiante)
  const { data: estudiantes } = await supabase
    .from('kinder_estudiantes')
    .select('*, kinder_sedes(*)')
    .or(`email_acudiente.ilike.${email},email_acudiente_2.ilike.${email}`);

  if (estudiantes && estudiantes.length > 0) {
    const estPrincipal = estudiantes[0];
    return {
      rol: 'familiar',
      email,
      estudiantes, // Soporta si tienen más de 1 hijo
      sede_id: estPrincipal.sede_id,
      sede_nombre: estPrincipal.kinder_sedes?.nombre || '',
      logo_url: estPrincipal.kinder_sedes?.logo_url || 'logo-sede-1.png'
    };
  }

  return null; // Correo no autorizado en el jardín
}

// Aplica el logo dinámico en el encabezado según la sede del usuario
function aplicarLogoSede(logoUrl, sedeNombre) {
  const imgLogo = document.getElementById('logo-jardin-header');
  const txtSede = document.getElementById('nombre-sede-header');
  if (imgLogo && logoUrl) imgLogo.src = logoUrl;
  if (txtSede && sedeNombre) txtSede.textContent = sedeNombre;
}

// ================= 3. TARIFAS DISCRIMINADAS POR ALUMNO (SOLO DIRECTORA) =================
async function cargarTarifasEstudiante(estudianteId, contenedorId) {
  const [{ data: tarifas }, { data: pagos }] = await Promise.all([
    supabase.from('kinder_tarifas_estudiante').select('*').eq('estudiante_id', estudianteId).eq('activo', true),
    supabase.from('kinder_pagos').select('monto, estado').eq('estudiante_id', estudianteId).eq('estado', 'pagado')
  ]);

  const totalPactado = (tarifas || []).reduce((acc, t) => acc + Number(t.valor_pactado), 0);
  const totalPagado = (pagos || []).reduce((acc, p) => acc + Number(p.monto), 0);
  const saldo = totalPactado - totalPagado;

  const html = `
    <div style="border:1px solid #e2e8f0; padding:12px; border-radius:8px; background:#f8fafc;">
      <h4 style="margin:0 0 8px 0;">💰 Valores Discriminados (Solo Directora)</h4>
      <ul style="margin:0 0 10px 0; padding-left:18px;">
        ${(tarifas || []).map(t => `<li><strong>${t.concepto}:</strong> $${Number(t.valor_pactado).toLocaleString('es-CO')}</li>`).join('') || '<li>Sin tarifas configuradas</li>'}
      </ul>
      <div style="display:flex; gap:12px; font-size:14px; border-top:1px solid #cbd5e1; padding-top:8px;">
        <span><strong>Pactado:</strong> $${totalPactado.toLocaleString('es-CO')}</span>
        <span style="color:#16a34a;"><strong>Pagado:</strong> $${totalPagado.toLocaleString('es-CO')}</span>
        <span style="color:${saldo > 0 ? '#dc2626' : '#16a34a'};"><strong>Saldo:</strong> $${saldo.toLocaleString('es-CO')}</span>
      </div>
    </div>
  `;
  document.getElementById(contenedorId).innerHTML = html;
}

async function agregarTarifaEstudiante(estudianteId, sedeId, concepto, valor) {
  const { error } = await supabase.from('kinder_tarifas_estudiante').insert([{
    estudiante_id: estudianteId,
    sede_id: sedeId,
    concepto,
    valor_pactado: Number(valor)
  }]);
  if (error) alert("Error guardando tarifa: " + error.message);
  else alert("Tarifa agregada correctamente.");
}

// ================= 4. DASHBOARD DIRECTORA CON FILTRO MES A MES =================
async function cargarDashboardMensual(sedeId, mesInicio, mesFin) {
  // mesInicio y mesFin en formato 'YYYY-MM' (ej: '2027-02' a '2027-05')
  let qPagos = supabase.from('kinder_pagos').select('monto, estado, mes_correspondiente, sede_id');
  let qGastos = supabase.from('kinder_gastos').select('monto, fecha, sede_id');

  if (sedeId && sedeId !== 'TODAS') {
    qPagos = qPagos.eq('sede_id', sedeId);
    qGastos = qGastos.eq('sede_id', sedeId);
  }

  const [{ data: pagos }, { data: gastos }] = await Promise.all([qPagos, qGastos]);

  // Filtrar por rango de meses seleccionados
  const pagosFiltrados = (pagos || []).filter(p => {
    if (!p.mes_correspondiente) return true;
    return (!mesInicio || p.mes_correspondiente >= mesInicio) && (!mesFin || p.mes_correspondiente <= mesFin);
  });

  const gastosFiltrados = (gastos || []).filter(g => {
    const mesGasto = (g.fecha || '').substring(0, 7);
    return (!mesInicio || mesGasto >= mesInicio) && (!mesFin || mesGasto <= mesFin);
  });

  const ingresos = pagosFiltrados.filter(p => p.estado === 'pagado').reduce((s, p) => s + Number(p.monto), 0);
  const mora = pagosFiltrados.filter(p => p.estado !== 'pagado').reduce((s, p) => s + Number(p.monto), 0);
  const totalGastos = gastosFiltrados.reduce((s, g) => s + Number(g.monto), 0);

  return {
    ingresos,
    mora,
    totalGastos,
    utilidad: ingresos - totalGastos
  };
}
