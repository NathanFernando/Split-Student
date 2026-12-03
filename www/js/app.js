// Estado de sesión del usuario activo
let usuarioSesion = JSON.parse(localStorage.getItem('splitstudent_sesion')) || null;
let fotoTicketActual = null;

// Estado global de la aplicación
let grupos = [];
let gastos = [];
let grupoSeleccionadoId = 'todos';
let modoPrivacidad = false;

// --- SENSORES NATIVOS CORDOVA ---
document.addEventListener('deviceready', () => {
    HardwareManager.inicializarSensores({
        // Sensor 1 (Acelerómetro): al agitar el teléfono, abre el modal de registro rápido
        onShake: () => {
            if (!usuarioSesion) return;
            const modalGasto = document.getElementById('modal-gasto');
            if (!modalGasto.isOpen) {
                abrirModalNuevoGasto();
                mostrarToast('¡Movimiento detectado! Registro rápido abierto.', 'secondary');
            }
        },
        // Sensor 2 (Proximidad): al acercar la mano, alterna el modo privacidad (solo si no hay modales abiertos)
        onProximidadCambio: () => {
            if (!usuarioSesion) return;
            const hayModalAbierto = Array.from(document.querySelectorAll('ion-modal')).some(m => m.isOpen);
            if (hayModalAbierto) return;

            alternarModoPrivacidad(!modoPrivacidad);
            mostrarToast(
                modoPrivacidad ? 'Modo privacidad activado' : 'Saldos visibles',
                'primary'
            );
        }
    });
}, false);

document.addEventListener('DOMContentLoaded', () => {
    configurarLogin();
    configurarEventosNavegacion();
    configurarModalesYFormularios();

    const contenidoPrincipal = document.getElementById('contenido-principal');
    const refresher = document.getElementById('refresher-principal');

    if (contenidoPrincipal && refresher) {
        contenidoPrincipal.addEventListener('ionScroll', (event) => {
            refresher.disabled = event.detail.scrollTop > 1;
        });

        refresher.addEventListener('ionRefresh', async (event) => {
            const scrollEl = await contenidoPrincipal.getScrollElement();
            if (scrollEl.scrollTop > 1) {
                event.target.complete();
                return;
            }

            try {
                const sincronizado = await sincronizarDatosConServidor();
                renderizarTodo();

                const selectGrupo = document.getElementById('gasto-grupo');
                const grupoActivoId = (selectGrupo && selectGrupo.value) || (grupos[0] && grupos[0].id);
                if (grupoActivoId && typeof actualizarOpcionesPagador === 'function') {
                    actualizarOpcionesPagador(grupoActivoId);
                }

                if (sincronizado) {
                    mostrarToast('Datos actualizados', 'success');
                }
            } finally {
                event.target.complete();
            }
        });
    }

    if (usuarioSesion) {
        mostrarAppPrincipal();
    }
});

// --- INICIO Y CIERRE DE SESIÓN ---
function autocompletarLogin(correo) {
    document.getElementById('login-correo').value = correo;
    document.getElementById('login-password').value = 'hash_prueba_123';
}

// --- ESTADO DE CARGA PARA LOGIN / REGISTRO ---
// El servidor de Render puede tardar en "despertar" tras un rato sin uso.
// Mientras esperamos: bloqueamos el formulario (evita doble registro) y
// mostramos un spinner dentro del mismo botón.
let autenticando = false;

function iniciarCargaAuth(form, textoCarga) {
    const btn = form.querySelector('ion-button[type="submit"]');
    const controles = form.querySelectorAll('ion-input, ion-button[type="button"]');
    const htmlOriginal = btn.innerHTML;

    autenticando = true;
    controles.forEach(c => { c.disabled = true; });
    btn.disabled = true;
    btn.innerHTML = `<ion-spinner name="crescent" slot="start"></ion-spinner>${textoCarga}`;

    // Si tarda, avisamos que el servidor está despertando
    const temporizador = setTimeout(() => {
        btn.innerHTML = '<ion-spinner name="crescent" slot="start"></ion-spinner>Despertando el servidor, espera un momento...';
    }, 4000);

    return function terminarCarga() {
        clearTimeout(temporizador);
        autenticando = false;
        controles.forEach(c => { c.disabled = false; });
        btn.disabled = false;
        btn.innerHTML = htmlOriginal;
    };
}

function configurarLogin() {
    const formLogin = document.getElementById('form-login');
    const formRegistro = document.getElementById('form-registro');

    // 1. Alternar entre Login y Registro rápido
    document.getElementById('btn-ir-registro').addEventListener('click', () => {
        formLogin.classList.add('oculto');
        formRegistro.classList.remove('oculto');
    });

    document.getElementById('btn-ir-login').addEventListener('click', () => {
        formRegistro.classList.add('oculto');
        formLogin.classList.remove('oculto');
    });

    // 2. Enviar Inicio de Sesión
    formLogin.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (autenticando) return; // evita envíos repetidos (botón o tecla Enter)

        const correo = document.getElementById('login-correo').value.trim();
        const password = document.getElementById('login-password').value.trim();

        if (!correo || !password) {
            mostrarToast('Ingresa tu correo electrónico y contraseña.', 'warning');
            return;
        }

        const terminarCarga = iniciarCargaAuth(formLogin, 'Entrando...');
        try {
            const res = await ApiService.login(correo, password);
            usuarioSesion = res.usuario;
            localStorage.setItem('splitstudent_sesion', JSON.stringify(usuarioSesion));
            await mostrarAppPrincipal();
            mostrarToast(`Bienvenido, ${usuarioSesion.nombre}`, 'success');
        } catch (error) {
            mostrarToast(error.message, 'danger');
        } finally {
            terminarCarga();
        }
    });

    // 3. Enviar Registro Rápido
    formRegistro.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (autenticando) return; // evita registrar la misma cuenta 2 veces

        const nombre = document.getElementById('reg-nombre').value.trim();
        const correo = document.getElementById('reg-correo').value.trim();
        const password = document.getElementById('reg-password').value.trim();

        if (!nombre || !correo || !password) {
            mostrarToast('Completa usuario, correo electrónico y contraseña.', 'warning');
            return;
        }

        const terminarCarga = iniciarCargaAuth(formRegistro, 'Creando cuenta...');
        try {
            const res = await ApiService.registrarUsuario(nombre, correo, password);
            usuarioSesion = res.usuario;
            localStorage.setItem('splitstudent_sesion', JSON.stringify(usuarioSesion));
            formRegistro.reset();
            await mostrarAppPrincipal();
            mostrarToast(`¡Cuenta creada! Bienvenido, ${usuarioSesion.nombre}`, 'success');
        } catch (error) {
            mostrarToast(error.message, 'danger');
        } finally {
            terminarCarga();
        }
    });

    // 4. Cerrar Sesión (restaura siempre la vista de Login por defecto)
    document.getElementById('btn-cerrar-sesion').addEventListener('click', () => {
        localStorage.removeItem('splitstudent_sesion');
        usuarioSesion = null;
        grupos = [];
        gastos = [];
        StorageService.guardarGrupos([]);
        StorageService.guardarGastos([]);
        grupoSeleccionadoId = 'todos';

        document.getElementById('contenedor-app').classList.add('oculto');
        document.getElementById('vista-login').classList.remove('oculto');

        formRegistro.classList.add('oculto');
        formLogin.classList.remove('oculto');
        formLogin.reset();
        formRegistro.reset();
    });
}

async function mostrarAppPrincipal() {
    document.getElementById('vista-login').classList.add('oculto');
    document.getElementById('contenedor-app').classList.remove('oculto');

    // 1. Pinta de inmediato los datos locales para que la app abra al instante
    const gruposLocales = StorageService.obtenerGrupos();
    const gastosLocales = StorageService.obtenerGastos();
    if (gruposLocales.length > 0 || gastosLocales.length > 0) {
        grupos = gruposLocales;
        gastos = gastosLocales;
        renderizarTodo();
    }

    // 2. Sincroniza con Render y actualiza si hubo cambios
    const actualizado = await sincronizarDatosConServidor();
    if (actualizado) {
        renderizarTodo();
    }
}

function calcularLiquidacionesExactas(grupo) {
    const activos = gastos.filter(g => g.grupoId === grupo.id && !g.liquidado);
    const gastosComunes = activos.filter(g => g.tipo !== 'abono');
    const abonosDirectos = activos.filter(g => g.tipo === 'abono');

    const total = gastosComunes.reduce((acc, g) => acc + g.monto, 0);
    const cuotaPorPersona = grupo.miembros.length > 0 ? total / grupo.miembros.length : 0;

    const saldos = {};
    const deudores = [];
    const acreedores = [];

    grupo.miembros.forEach(miembro => {
        const mLower = miembro.toLowerCase();
        const pagoGastos = gastosComunes
            .filter(g => g.pagadoPor.toLowerCase() === mLower)
            .reduce((acc, g) => acc + g.monto, 0);
        const abonosEnviados = abonosDirectos
            .filter(a => a.pagadoPor.toLowerCase() === mLower)
            .reduce((acc, a) => acc + a.monto, 0);
        const abonosRecibidos = abonosDirectos
            .filter(a => a.receptor && a.receptor.toLowerCase() === mLower)
            .reduce((acc, a) => acc + a.monto, 0);

        // Positivo = le deben dinero; Negativo = debe dinero
        const neto = Number(((pagoGastos + abonosEnviados - abonosRecibidos) - cuotaPorPersona).toFixed(2));
        saldos[miembro] = neto;

        if (neto < -0.01) {
            deudores.push({ nombre: miembro, restante: Math.abs(neto) });
        } else if (neto > 0.01) {
            acreedores.push({ nombre: miembro, restante: neto });
        }
    });

    // Empareja exactamente cuánto le debe cada deudor a cada acreedor
    const transferencias = [];
    let i = 0, j = 0;
    while (i < deudores.length && j < acreedores.length) {
        const montoAPagar = Number(Math.min(deudores[i].restante, acreedores[j].restante).toFixed(2));
        if (montoAPagar > 0) {
            transferencias.push({
                de: deudores[i].nombre,
                para: acreedores[j].nombre,
                monto: montoAPagar
            });
        }
        deudores[i].restante = Number((deudores[i].restante - montoAPagar).toFixed(2));
        acreedores[j].restante = Number((acreedores[j].restante - montoAPagar).toFixed(2));

        if (deudores[i].restante <= 0.01) i++;
        if (acreedores[j].restante <= 0.01) j++;
    }

    return { total, cuotaPorPersona, saldos, transferencias };
}


async function sincronizarDatosConServidor(silencioso = false) {
    if (!usuarioSesion) return false;
    try {
        const [resGrupos, resGastos] = await Promise.all([
            ApiService.obtenerGrupos(usuarioSesion.id_usuario),
            ApiService.obtenerGastos(usuarioSesion.id_usuario)
        ]);
        grupos = resGrupos.data;
        gastos = resGastos.data.map(g => {
            const instancia = new Gasto(
                g.id, g.grupoId, g.concepto, g.monto,
                g.pagadoPor, g.fecha, g.fotoTicket, g.liquidado
            );
            instancia.tipo = g.tipo || 'gasto';
            instancia.receptor = g.receptor || null;
            return instancia;
        });
        StorageService.guardarGrupos(grupos);
        StorageService.guardarGastos(gastos);
        return true;
    } catch (error) {
        if (silencioso) return false; // conserva lo que ya está en pantalla
        grupos = StorageService.obtenerGrupos();
        gastos = StorageService.obtenerGastos();
        mostrarToast('Modo sin conexión: mostrando respaldo local.', 'warning');
        return false;
    }
}

// Sincroniza sin bloquear la pantalla; cuando termina, redibuja con los datos reales
function sincronizarEnSegundoPlano() {
    sincronizarDatosConServidor(true).then(renderizarTodo);
}

// --- NAVEGACIÓN ENTRE VISTAS ---
function configurarEventosNavegacion() {
    const itemsMenu = document.querySelectorAll('.nav-item[data-vista]');
    itemsMenu.forEach(item => {
        item.addEventListener('click', () => {
            const vistaDestino = item.getAttribute('data-vista');
            cambiarVista(vistaDestino);

            itemsMenu.forEach(i => i.classList.remove('active'));
            item.classList.add('active');
        });
    });

    document.getElementById('btn-privacidad').addEventListener('click', () => {
        alternarModoPrivacidad(!modoPrivacidad);
    });

    document.getElementById('filtro-grupo').addEventListener('ionChange', (e) => {
        grupoSeleccionadoId = e.detail.value;
        renderizarGastosYBalances();
    });
}

function cambiarVista(idVista) {
    const vistaActiva = document.getElementById(idVista);
    if (!vistaActiva) return;

    document.querySelectorAll('.vista-seccion').forEach(sec => {
        if (sec.id !== idVista) sec.classList.add('oculto');
    });

    if (vistaActiva.classList.contains('oculto')) {
        vistaActiva.classList.remove('oculto');
    }

    // Sincroniza siempre la pestaña activa en el menú lateral
    document.querySelectorAll('.nav-item[data-vista]').forEach(item => {
        item.classList.toggle('active', item.getAttribute('data-vista') === idVista);
    });

    const titulo = idVista === 'vista-grupos' ? 'Mis Grupos' : 'Gastos y Saldos';
    document.getElementById('titulo-vista').textContent = titulo;
}

function alternarModoPrivacidad(activar) {
    modoPrivacidad = activar;
    const icono = document.getElementById('icono-privacidad');
    const badge = document.getElementById('badge-modo-privacidad');

    if (modoPrivacidad) {
        document.body.classList.add('modo-privacidad-activo');
        icono.setAttribute('name', 'eye-off-outline');
        badge.textContent = 'Oculto';
        badge.setAttribute('color', 'warning');
    } else {
        document.body.classList.remove('modo-privacidad-activo');
        icono.setAttribute('name', 'eye-outline');
        badge.textContent = 'Visible';
        badge.setAttribute('color', 'light');
    }
}

// Limpia formularios con componentes Ionic usando sus propiedades,
// en vez de form.reset() (que solo vacía el <input> nativo y desincroniza el componente).
function resetearFormIonic(form) {
    form.querySelectorAll('ion-input, ion-textarea, ion-select').forEach(el => {
        el.value = el.tagName === 'ION-SELECT' ? undefined : '';
    });
}

// --- MODALES, FORMULARIOS Y VALIDACIONES ---
function configurarModalesYFormularios() {
    const modalGasto = document.getElementById('modal-gasto');
    const modalGrupo = document.getElementById('modal-grupo');
    const modalAbono = document.getElementById('modal-abono');
    const modalUnirse = document.getElementById('modal-unirse');
    let deudaMaximaActual = 0;

    // 1. Captura de foto con cámara nativa
    document.getElementById('btn-tomar-foto').addEventListener('click', async () => {
        try {
            const fotoDataUrl = await HardwareManager.capturarComprobante();
            fotoTicketActual = fotoDataUrl;
            document.getElementById('img-preview-ticket').src = fotoDataUrl;
            document.getElementById('contenedor-preview-ticket').classList.remove('oculto');
            mostrarToast('Comprobante capturado correctamente.', 'success');
        } catch (error) {
            mostrarToast(error.message, 'warning');
        }
    });

    // 2. Apertura y cierre de modales de Gasto y Grupo
    document.getElementById('btn-abrir-modal-gasto').addEventListener('click', () => abrirModalNuevoGasto());
    document.getElementById('btn-cerrar-modal-gasto').addEventListener('click', () => modalGasto.dismiss());
    document.getElementById('gasto-grupo').addEventListener('ionChange', (e) => {
        const esEdicion = Boolean(document.getElementById('gasto-id').value);
        if (!esEdicion && e.detail.value) {
            actualizarOpcionesPagador(e.detail.value, usuarioSesion ? usuarioSesion.nombre : null);
        }
    });

    document.getElementById('btn-abrir-modal-grupo').addEventListener('click', () => {
        document.getElementById('form-grupo').reset();
        modalGrupo.present();
    });
    document.getElementById('btn-cerrar-modal-grupo').addEventListener('click', () => modalGrupo.dismiss());


    // 3. Lógica dinámica del Modal de Abonos (cálculo exacto y tope máximo)
    const actualizarOpcionesAbono = () => {
        // Fuente de verdad: siempre el usuario en sesión
        const inputPagador = document.getElementById('abono-pagador');
        if (inputPagador) {
            inputPagador.value = usuarioSesion ? usuarioSesion.nombre : '';
        }

        const gId = parseInt(document.getElementById('abono-grupo').value);
        const selectReceptor = document.getElementById('abono-receptor');
        const infoDiv = document.getElementById('info-deuda-exacta');
        selectReceptor.innerHTML = '';
        deudaMaximaActual = 0;

        const grupo = grupos.find(g => g.id === gId);
        if (!grupo || !usuarioSesion) return;

        const { transferencias } = calcularLiquidacionesExactas(grupo);
        const misDeudas = transferencias.filter(
            t => t.de.toLowerCase() === usuarioSesion.nombre.toLowerCase()
        );

        if (misDeudas.length === 0) {
            infoDiv.textContent = 'No tienes deudas pendientes en este grupo ($0.00).';
            document.getElementById('abono-monto').value = '';
            return;
        }

        misDeudas.forEach(d => {
            const opt = document.createElement('ion-select-option');
            opt.value = d.para;
            opt.textContent = `${d.para} (Le debes $${d.monto.toFixed(2)})`;
            selectReceptor.appendChild(opt);
        });

        selectReceptor.value = misDeudas[0].para;
        deudaMaximaActual = misDeudas[0].monto;
        document.getElementById('abono-monto').value = deudaMaximaActual.toFixed(2);
        infoDiv.textContent = `Deuda exacta con ${misDeudas[0].para}: $${deudaMaximaActual.toFixed(2)} MXN`;
    };

        document.getElementById('btn-abrir-modal-abono').addEventListener('click', () => {
        // Sin formAbono.reset(): se limpian las propiedades de los componentes Ionic
        resetearFormIonic(document.getElementById('form-abono'));
        deudaMaximaActual = 0;
        document.getElementById('info-deuda-exacta').textContent =
            'Selecciona el grupo y la persona para ver cuánto le debes exactamente.';

        llenarSelectGrupos('abono-grupo');

        if (grupoSeleccionadoId !== 'todos') {
            document.getElementById('abono-grupo').value = parseInt(grupoSeleccionadoId, 10);
        } else if (grupos.length > 0) {
            document.getElementById('abono-grupo').value = grupos[0].id;
        }

        // Rellena el pagador (usuario en sesión), el receptor y el monto
        actualizarOpcionesAbono();
        modalAbono.present();
    });

    document.getElementById('abono-grupo').addEventListener('ionChange', actualizarOpcionesAbono);

    document.getElementById('abono-receptor').addEventListener('ionChange', (e) => {
        const gId = parseInt(document.getElementById('abono-grupo').value);
        const receptorSel = e.detail.value;
        const grupo = grupos.find(g => g.id === gId);
        if (!grupo || !receptorSel) return;

        const { transferencias } = calcularLiquidacionesExactas(grupo);
        const deuda = transferencias.find(
            t => t.de.toLowerCase() === usuarioSesion.nombre.toLowerCase() &&
                 t.para.toLowerCase() === receptorSel.toLowerCase()
        );
        deudaMaximaActual = deuda ? deuda.monto : 0;
        document.getElementById('abono-monto').value = deudaMaximaActual > 0 ? deudaMaximaActual.toFixed(2) : '';
        document.getElementById('info-deuda-exacta').textContent = deudaMaximaActual > 0
            ? `Deuda exacta con ${receptorSel}: $${deudaMaximaActual.toFixed(2)} MXN`
            : `No le debes dinero a ${receptorSel}.`;
    });

    document.getElementById('btn-cerrar-modal-abono').addEventListener('click', () => modalAbono.dismiss());

    // 4. Submit Crear Grupo (conectado a API SQL)
    document.getElementById('form-grupo').addEventListener('submit', async (e) => {
        e.preventDefault();
        const nombre = document.getElementById('grupo-nombre').value.trim();
        const descripcion = document.getElementById('grupo-descripcion').value.trim();
        const miembrosTexto = document.getElementById('grupo-miembros').value.trim();

        if (!nombre) {
            mostrarToast('Escribe un nombre para el grupo.', 'warning');
            return;
        }

        const miembros = miembrosTexto
            ? miembrosTexto.split(',').map(m => m.trim()).filter(m => m !== '')
            : [];

        if (!miembros.some(m => m.toLowerCase() === usuarioSesion.nombre.toLowerCase())) {
            miembros.unshift(usuarioSesion.nombre);
        }

                try {
            const res = await ApiService.crearGrupo({
                nombre,
                descripcion: descripcion || 'Grupo de gastos compartidos',
                id_creador: usuarioSesion.id_usuario,
                miembros_nombres: miembros
            });
            grupos.unshift({
                id: res.id_grupo,
                nombre,
                descripcion: descripcion || 'Grupo de gastos compartidos',
                codigo: res.codigo_invitacion,
                creador: usuarioSesion.nombre,
                rol: 'admin',
                miembros
            });
            modalGrupo.dismiss();
            renderizarTodo();
            sincronizarEnSegundoPlano();
            mostrarToast('Grupo creado. ¡Comparte el código para invitar!', 'success');
        } catch (error) {
            mostrarToast(error.message, 'danger');
        }
    });

// 5. Submit Registrar / Editar Gasto (con bloqueo anti-doble envío)
    let guardandoGasto = false;
    document.getElementById('form-gasto').addEventListener('submit', async (e) => {
        e.preventDefault();
        if (guardandoGasto) return; // Ignora clics adicionales mientras envía

        const idExistente = document.getElementById('gasto-id').value;
        const grupoId = parseInt(document.getElementById('gasto-grupo').value);
        const concepto = document.getElementById('gasto-concepto').value.trim();
        const monto = parseFloat(document.getElementById('gasto-monto').value);
        const pagadoPor = document.getElementById('gasto-pagador').value.trim();

        if (!grupoId || !concepto || isNaN(monto) || monto <= 0 || !pagadoPor) {
            mostrarToast('Verifica que todos los campos sean válidos y el monto sea mayor a 0.', 'danger');
            return;
        }

        const btnSubmit = e.target.querySelector('ion-button[type="submit"]');
        const textoOriginal = btnSubmit ? btnSubmit.textContent : '';
        guardandoGasto = true;
        if (btnSubmit) {
            btnSubmit.disabled = true;
            btnSubmit.textContent = 'Guardando...';
        }

        try {
            if (idExistente) {
                await ApiService.editarGasto(idExistente, { grupoId, concepto, monto, pagadoPor });
                const g = gastos.find(x => x.id === parseInt(idExistente));
                if (g) { g.grupoId = grupoId; g.concepto = concepto; g.monto = monto; g.pagadoPor = pagadoPor; }
                mostrarToast('Gasto actualizado correctamente.', 'success');
            } else {
                const fotoLimpia = limpiarDataUrlImagen(fotoTicketActual);
                const res = await ApiService.crearGasto({
                    grupoId,
                    tipo: 'gasto',
                    concepto,
                    monto,
                    pagadoPor,
                    fotoTicket: fotoLimpia
                });
                const nuevo = new Gasto(res.id_gasto, grupoId, concepto, monto, pagadoPor, null, fotoLimpia, false);
                nuevo.tipo = 'gasto';
                nuevo.receptor = null;
                gastos.unshift(nuevo);
                mostrarToast('Gasto registrado en el grupo.', 'success');
            }

            fotoTicketActual = null;
            document.getElementById('contenedor-preview-ticket').classList.add('oculto');
            modalGasto.dismiss();
            renderizarTodo();
            sincronizarEnSegundoPlano();
        } catch (error) {
            mostrarToast(error.message, 'danger');
        } finally {
            guardandoGasto = false;
            if (btnSubmit) {
                btnSubmit.disabled = false;
                btnSubmit.textContent = textoOriginal;
            }
        }
    });

// 6. Submit Registrar Abono / Liquidar Deuda (con candado de deuda exacta y anti-doble envío)
    let guardandoAbono = false;
    document.getElementById('form-abono').addEventListener('submit', async (e) => {
        e.preventDefault();
        if (guardandoAbono) return;

        const grupoId = parseInt(document.getElementById('abono-grupo').value);
        const pagadoPor = document.getElementById('abono-pagador').value.trim() || (usuarioSesion ? usuarioSesion.nombre : '');
        const receptor = document.getElementById('abono-receptor').value;
        const monto = parseFloat(document.getElementById('abono-monto').value);

        if (!grupoId || !receptor || isNaN(monto) || monto <= 0) {
            mostrarToast('Selecciona a quién le debes e ingresa un monto válido.', 'warning');
            return;
        }

        if (monto > deudaMaximaActual + 0.01) {
            mostrarToast(`Solo le debes $${deudaMaximaActual.toFixed(2)} MXN a ${receptor}. No puedes abonar de más.`, 'danger');
            return;
        }

        const btnSubmit = e.target.querySelector('ion-button[type="submit"]');
        const textoOriginal = btnSubmit ? btnSubmit.textContent : '';
        guardandoAbono = true;
        if (btnSubmit) {
            btnSubmit.disabled = true;
            btnSubmit.textContent = 'Registrando...';
        }

        try {
            const res = await ApiService.crearGasto({
                grupoId,
                tipo: 'abono',
                concepto: `Abono de ${pagadoPor} a ${receptor}`,
                monto,
                pagadoPor,
                receptor
            });
            const nuevo = new Gasto(res.id_gasto, grupoId, `Abono de ${pagadoPor} a ${receptor}`, monto, pagadoPor, null, null, false);
            nuevo.tipo = 'abono';
            nuevo.receptor = receptor;
            gastos.unshift(nuevo);

            modalAbono.dismiss();
            renderizarTodo();
            sincronizarEnSegundoPlano();
            mostrarToast('Abono registrado y saldo actualizado.', 'success');
        } catch (error) {
            mostrarToast(error.message, 'danger');
        } finally {
            guardandoAbono = false;
            if (btnSubmit) {
                btnSubmit.disabled = false;
                btnSubmit.textContent = textoOriginal;
            }
        }
    });
    // 7. Apertura, cierre y envío de Unirse a Grupo por Código
    document.getElementById('btn-abrir-modal-unirse').addEventListener('click', () => {
        document.getElementById('form-unirse').reset();
        modalUnirse.present();
    });

    document.getElementById('btn-cerrar-modal-unirse').addEventListener('click', () => modalUnirse.dismiss());

    document.getElementById('form-unirse').addEventListener('submit', async (e) => {
        e.preventDefault();
        const codigo = document.getElementById('unirse-codigo').value.trim().toUpperCase();
        if (!codigo) {
            mostrarToast('Ingresa un código de invitación válido.', 'warning');
            return;
        }

        try {
            const res = await ApiService.unirseAGrupo(codigo, usuarioSesion.id_usuario);
            modalUnirse.dismiss();
            await sincronizarDatosConServidor();
            renderizarTodo();
            mostrarToast(res.mensaje, 'success');
        } catch (error) {
            mostrarToast(error.message, 'danger');
        }
    });
}

document.getElementById('btn-cerrar-visor-ticket').addEventListener('click', () => {
        document.getElementById('modal-visor-ticket').dismiss();
    });
    document.getElementById('btn-descargar-ticket').addEventListener('click', descargarTicketActual);

function actualizarOpcionesPagador(grupoId, nombrePreferido = null) {
    const selectPagador = document.getElementById('gasto-pagador');
    const grupo = grupos.find(g => Number(g.id) === Number(grupoId));
    if (!selectPagador) return;

    const miembros = grupo && Array.isArray(grupo.miembros) ? grupo.miembros : [];
    selectPagador.innerHTML = miembros
        .map(nombre => `<ion-select-option value="${nombre}">${nombre}</ion-select-option>`)
        .join('');

    const objetivo = nombrePreferido || (usuarioSesion ? usuarioSesion.nombre : '');

    // Espera a que Ionic registre las <ion-select-option> antes de asignar el valor
    setTimeout(() => {
        const encontrado = miembros.find(
            m => m.toLowerCase() === String(objetivo).toLowerCase()
        );
        selectPagador.value = encontrado || (miembros[0] || '');
    }, 50);
}

function abrirModalNuevoGasto() {
    document.getElementById('form-gasto').reset();
    document.getElementById('gasto-id').value = '';
    fotoTicketActual = null;
    document.getElementById('contenedor-preview-ticket').classList.add('oculto');
    document.getElementById('titulo-modal-gasto').textContent = 'Registrar Gasto';

    llenarSelectGrupos('gasto-grupo');

    const grupoInicialId = grupoSeleccionadoId !== 'todos'
        ? parseInt(grupoSeleccionadoId, 10)
        : (grupos[0] ? grupos[0].id : null);

    if (grupoInicialId) {
        document.getElementById('gasto-grupo').value = grupoInicialId;
        actualizarOpcionesPagador(grupoInicialId, usuarioSesion ? usuarioSesion.nombre : null);
    }

    document.getElementById('modal-gasto').present();
}

function editarGasto(id) {
    const gasto = gastos.find(g => g.id === id);
    if (!gasto) return;

    llenarSelectGrupos('gasto-grupo');
    document.getElementById('gasto-id').value = gasto.id;
    document.getElementById('gasto-grupo').value = gasto.grupoId;
    document.getElementById('gasto-concepto').value = gasto.concepto;
    document.getElementById('gasto-monto').value = gasto.monto;
    document.getElementById('titulo-modal-gasto').textContent = 'Editar Gasto';

    actualizarOpcionesPagador(gasto.grupoId, gasto.pagadoPor);

    document.getElementById('modal-gasto').present();
}

async function eliminarGasto(id) {
    const alert = document.createElement('ion-alert');
    alert.header = 'Confirmar eliminación';
    alert.message = '¿Deseas eliminar este registro?';
    alert.buttons = [
        { text: 'Cancelar', role: 'cancel' },
        {
            text: 'Eliminar',
            role: 'destructive',
                        handler: async () => {
                try {
                    await ApiService.eliminarGasto(id, usuarioSesion.id_usuario);
                    gastos = gastos.filter(g => g.id !== id);
                    renderizarTodo();
                    sincronizarEnSegundoPlano();
                    mostrarToast('Registro eliminado.', 'medium');
                } catch (error) {
                    mostrarToast(error.message, 'danger');
                }
            }
        }
    ];
    document.body.appendChild(alert);
    await alert.present();
}

async function alternarLiquidado(id) {
    try {
        await ApiService.alternarLiquidado(id);
        const g = gastos.find(x => x.id === id);
        if (g) g.liquidado = !g.liquidado;
        renderizarTodo();
        sincronizarEnSegundoPlano();
        mostrarToast('Estado de liquidación actualizado.', 'success');
    } catch (error) {
        mostrarToast(error.message, 'danger');
    }
}

function limpiarDataUrlImagen(url) {
    if (!url || typeof url !== 'string') return null;
    // Si tiene el prefijo "data:image/...;base64," repetido, deja solo uno
    return url.replace(/^(data:image\/[a-zA-Z0-9+.-]+;base64,)+/i, '$1');
}

// --- RENDERIZADO DE INTERFAZ Y CÁLCULO DE SALDOS ---
function renderizarTodo() {
    const totalActivo = gastos
        .filter(g => !g.liquidado && g.tipo !== 'abono')
        .reduce((acc, g) => acc + g.monto, 0);
    document.getElementById('total-general').textContent = `$${totalActivo.toFixed(2)} MXN`;

    renderizarGrupos();
    llenarSelectGrupos('filtro-grupo', true);
    renderizarGastosYBalances();
}

function renderizarGrupos() {
    const contAdmin = document.getElementById('contenedor-mis-grupos');
    const contInvitado = document.getElementById('contenedor-grupos-invitado');
    contAdmin.innerHTML = '';
    contInvitado.innerHTML = '';

    const misGrupos = grupos.filter(g => g.creador.toLowerCase() === usuarioSesion.nombre.toLowerCase());
    const gruposInvitado = grupos.filter(g => g.creador.toLowerCase() !== usuarioSesion.nombre.toLowerCase());

    if (misGrupos.length === 0) {
        contAdmin.innerHTML = '<ion-col size="12"><p class="ion-padding-start">Aún no has creado ningún grupo.</p></ion-col>';
    } else {
        misGrupos.forEach(grupo => contAdmin.appendChild(crearTarjetaGrupo(grupo, true)));
    }

    if (gruposInvitado.length === 0) {
        contInvitado.innerHTML = '<ion-col size="12"><p class="ion-padding-start">No participas como invitado en otros grupos.</p></ion-col>';
    } else {
        gruposInvitado.forEach(grupo => contInvitado.appendChild(crearTarjetaGrupo(grupo, false)));
    }
}

function crearTarjetaGrupo(grupo, esAdmin) {
    const gastosPendientes = gastos.filter(g => g.grupoId === grupo.id && !g.liquidado && g.tipo !== 'abono');
    const sumaPendiente = gastosPendientes.reduce((acc, g) => acc + g.monto, 0);

    const col = document.createElement('ion-col');
    col.setAttribute('size', '12');
    col.setAttribute('size-md', '6');
    col.setAttribute('size-lg', '4');

    const bloqueCodigoHTML = grupo.codigo
        ? `<div style="display:flex; justify-content:space-between; align-items:center; background:#f1f5f9; padding:6px 12px; border-radius:12px; margin-top:10px;">
               <span style="font-size:0.82rem; color:#475569;">Código: <strong style="color:#0f172a; letter-spacing:1px;">${grupo.codigo}</strong></span>
               <ion-button size="small" fill="clear" color="secondary" class="btn-compartir-codigo" style="margin:0; height:28px;">
                   <ion-icon slot="start" name="share-social-outline"></ion-icon>
                   Invitar
               </ion-button>
           </div>`
        : '';

    const botonEliminarHTML = esAdmin
        ? `<ion-button fill="clear" color="danger" size="small" class="btn-eliminar-grupo" title="Eliminar grupo">
               <ion-icon slot="icon-only" name="trash-outline"></ion-icon>
           </ion-button>`
        : `<ion-badge color="medium">Invitado</ion-badge>`;

    col.innerHTML = `
        <ion-card button class="card-grupo" data-id="${grupo.id}">
            <ion-card-header>
                <div style="display: flex; justify-content: space-between; align-items: center;">
                    <ion-card-subtitle>${grupo.miembros.length} integrantes • Admin: ${grupo.creador}</ion-card-subtitle>
                    ${botonEliminarHTML}
                </div>
                <ion-card-title>${grupo.nombre}</ion-card-title>
            </ion-card-header>
            <ion-card-content>
                <p>${grupo.descripcion}</p>
                <p class="ion-margin-top"><strong>Integrantes:</strong> ${grupo.miembros.join(', ')}</p>
                <h3 class="monto-sensible" style="color:${sumaPendiente > 0 ? '#d90429' : '#0f172a'}; margin-top:10px;">
                    Gasto acumulado: $${sumaPendiente.toFixed(2)}
                </h3>
                ${bloqueCodigoHTML}
            </ion-card-content>
        </ion-card>
    `;

    col.querySelector('.card-grupo').addEventListener('click', () => {
        grupoSeleccionadoId = grupo.id;
        cambiarVista('vista-gastos');
        renderizarGastosYBalances();
    });

    if (esAdmin) {
        col.querySelector('.btn-eliminar-grupo').addEventListener('click', (e) => {
            e.stopPropagation();
            eliminarGrupo(grupo.id);
        });
    }

    const btnCompartir = col.querySelector('.btn-compartir-codigo');
    if (btnCompartir) {
        btnCompartir.addEventListener('click', async (e) => {
            e.stopPropagation(); // Evita que se abra la vista de gastos al tocar Invitar
            const textoInvitacion = `¡Únete a mi grupo "${grupo.nombre}" en SplitStudent para dividir gastos! Usa el código: ${grupo.codigo}`;
            
            if (navigator.share) {
                try {
                    await navigator.share({
                        title: 'Invitación SplitStudent',
                        text: textoInvitacion
                    });
                } catch (err) {
                    // El usuario canceló el menú de compartir
                }
            } else if (navigator.clipboard) {
                await navigator.clipboard.writeText(textoInvitacion);
                mostrarToast(`Código ${grupo.codigo} copiado al portapapeles.`, 'secondary');
            }
        });
    }
    return col;
    
}

async function eliminarGrupo(id) {
    const grupo = grupos.find(g => g.id === id);
    if (!grupo) return;

    const alert = document.createElement('ion-alert');
    alert.header = 'Eliminar grupo';
    alert.message = `¿Deseas eliminar "${grupo.nombre}"? (El servidor bloqueará la acción si existen gastos sin saldar).`;
    alert.buttons = [
        { text: 'Cancelar', role: 'cancel' },
        {
            text: 'Eliminar',
            role: 'destructive',
            handler: async () => {
                try {
                    await ApiService.eliminarGrupo(id, usuarioSesion.id_usuario);
                    if (grupoSeleccionadoId === id) {
                        grupoSeleccionadoId = 'todos';
                    }
                    await sincronizarDatosConServidor();
                    renderizarTodo();
                    mostrarToast('Grupo eliminado correctamente.', 'success');
                } catch (error) {
                    mostrarToast(error.message, 'danger');
                }
            }
        }
    ];
    document.body.appendChild(alert);
    await alert.present();
}

function renderizarGastosYBalances() {
    const contenedorGastos = document.getElementById('contenedor-gastos');
    const contenedorBalances = document.getElementById('contenedor-balances');
    contenedorGastos.innerHTML = '';

    const gastosFiltrados = grupoSeleccionadoId === 'todos'
        ? gastos
        : gastos.filter(g => g.grupoId === parseInt(grupoSeleccionadoId));

    // Cálculo de saldos por integrante (sin mostrar cuota c/u)
    if (grupoSeleccionadoId !== 'todos') {
        const grupo = grupos.find(g => g.id === parseInt(grupoSeleccionadoId));
        if (grupo) {
            document.getElementById('subtitulo-grupo-actual').textContent = `Gastos: ${grupo.nombre}`;
            const { total, saldos, transferencias } = calcularLiquidacionesExactas(grupo);

            let htmlBalances = `<p><strong>Gasto del grupo:</strong> <span class="monto-sensible">$${total.toFixed(2)}</span></p>`;

            grupo.miembros.forEach(miembro => {
                const diferencia = saldos[miembro] || 0;
                const color = Math.abs(diferencia) <= 0.01 ? 'medium' : (diferencia > 0 ? 'success' : 'danger');
                const textoEstado = Math.abs(diferencia) <= 0.01
                    ? 'Al corriente ($0.00)'
                    : (diferencia > 0 ? `Le deben $${diferencia.toFixed(2)}` : `Debe $${Math.abs(diferencia).toFixed(2)}`);

                htmlBalances += `
                    <ion-chip color="${color}">
                        <ion-label>${miembro}: <span class="monto-sensible">${textoEstado}</span></ion-label>
                    </ion-chip>
                `;
            });

            htmlBalances += `<div class="ion-margin-top" style="border-top: 1px solid #e2e8f0; padding-top: 10px;">
                <p style="margin:0 0 6px 0; font-weight:700; color:#0f172a;">Pagos exactos para liquidar:</p>`;

            if (transferencias.length === 0) {
                htmlBalances += `<p style="margin:0; color:#15803d; font-weight:600;">Todas las cuentas están saldadas ($0.00).</p>`;
            } else {
                transferencias.forEach(t => {
                    htmlBalances += `<p style="margin:4px 0; font-size:0.92rem;">• <strong>${t.de}</strong> debe pagar <span class="monto-sensible" style="color:#0369a1; font-weight:700;">$${t.monto.toFixed(2)}</span> a <strong>${t.para}</strong></p>`;
                });
            }
            htmlBalances += `</div>`;
            contenedorBalances.innerHTML = htmlBalances;
        }
    } else {
        document.getElementById('subtitulo-grupo-actual').textContent = 'Todos los Gastos';
        contenedorBalances.innerHTML = '<p>Selecciona un grupo específico para ver el desglose individual.</p>';
    }

    // Renderizar tarjetas de gastos y abonos en un solo lote (DocumentFragment)
    const usuarioActualLower = usuarioSesion.nombre.toLowerCase();
    const fragmento = document.createDocumentFragment();

    gastosFiltrados.forEach(gasto => {
        const grupo = grupos.find(gr => gr.id === gasto.grupoId);
        const esAbono = gasto.tipo === 'abono';

        // Permiso: solo el creador del gasto/abono o el admin del grupo puede eliminarlo
        const esAdminGrupo = grupo && grupo.creador.toLowerCase() === usuarioActualLower;
        const esAutorRegistro = gasto.pagadoPor.toLowerCase() === usuarioActualLower;
        const puedeEliminar = esAdminGrupo || esAutorRegistro;

        const col = document.createElement('ion-col');
        col.setAttribute('size', '12');
        col.setAttribute('size-md', '6');

        const fotoLimpia = limpiarDataUrlImagen(gasto.fotoTicket);
        const imagenTicketHTML = fotoLimpia
            ? `<div class="ion-margin-top" style="display:flex; align-items:center; gap:10px;">
                   <img src="${fotoLimpia}" alt="Ticket"
                        loading="lazy" decoding="async"
                        onclick="abrirVisorTicket(${gasto.id})"
                        style="max-height: 110px; border-radius: 12px; border: 1px solid #e2e8f0; cursor: pointer;">
                   <ion-button size="small" fill="clear" color="secondary" onclick="abrirVisorTicket(${gasto.id})">
                       <ion-icon slot="start" name="expand-outline"></ion-icon>
                       Ver / Descargar
                   </ion-button>
               </div>`
            : '';

        const botonEliminarHTML = puedeEliminar
            ? `<ion-button size="small" fill="outline" color="danger" onclick="eliminarGasto(${gasto.id})">
                   Eliminar
               </ion-button>`
            : '';

        col.innerHTML = `
            <ion-card class="card-gasto ${gasto.liquidado ? 'badge-liquidado' : ''}">
                <ion-card-header>
                    <div style="display:flex; justify-content:space-between; align-items:center;">
                        <ion-card-subtitle>${grupo ? grupo.nombre : 'Grupo'} • ${gasto.fecha}</ion-card-subtitle>
                        <ion-badge color="${esAbono ? 'secondary' : 'light'}">${esAbono ? 'Abono' : 'Gasto'}</ion-badge>
                    </div>
                    <ion-card-title>${gasto.concepto}</ion-card-title>
                </ion-card-header>
                <ion-card-content>
                    <p><strong>${esAbono ? 'Abonó:' : 'Pagó:'}</strong> ${gasto.pagadoPor} ${esAbono && gasto.receptor ? `→ <strong>Recibió:</strong> ${gasto.receptor}` : ''}</p>
                    <h2 class="monto-sensible" style="color:${esAbono ? '#0ea5e9' : '#0f172a'};">$${gasto.monto.toFixed(2)} MXN</h2>
                    ${imagenTicketHTML}
                    <div class="ion-margin-top">
                        ${!esAbono ? `
                            <ion-button size="small" fill="outline" color="success" onclick="alternarLiquidado(${gasto.id})">
                                ${gasto.liquidado ? 'Reabrir' : 'Saldar'}
                            </ion-button>
                            <ion-button size="small" fill="outline" color="primary" onclick="editarGasto(${gasto.id})">
                                Editar
                            </ion-button>
                        ` : ''}
                        ${botonEliminarHTML}
                    </div>
                </ion-card-content>
            </ion-card>
        `;
        fragmento.appendChild(col);
    });

    contenedorGastos.appendChild(fragmento);
}


function llenarSelectGrupos(idSelect, incluirTodos = false) {
    const select = document.getElementById(idSelect);
    if (!select) return;

    const firmaNueva = (incluirTodos ? 'todos|' : '') + grupos.map(g => `${g.id}:${g.nombre}`).join('|');
    if (select.dataset.firmaOpciones !== firmaNueva) {
        select.innerHTML = '';
        if (incluirTodos) {
            const optTodos = document.createElement('ion-select-option');
            optTodos.value = 'todos';
            optTodos.textContent = 'Todos los grupos';
            select.appendChild(optTodos);
        }
        grupos.forEach(g => {
            const opt = document.createElement('ion-select-option');
            opt.value = g.id;
            opt.textContent = g.nombre;
            select.appendChild(opt);
        });
        select.dataset.firmaOpciones = firmaNueva;
    }

    if (incluirTodos) {
        setTimeout(() => { select.value = grupoSeleccionadoId; }, 20);
    }
}

async function mostrarToast(mensaje, color = 'dark') {
    const toast = document.createElement('ion-toast');
    toast.message = mensaje;
    toast.duration = 2200;
    toast.color = color;
    toast.position = 'bottom';
    toast.addEventListener('didDismiss', () => toast.remove());
    document.body.appendChild(toast);
    await toast.present();
}

let ticketVisorActual = { dataUrl: null, nombreArchivo: 'comprobante.jpg' };

function abrirVisorTicket(id) {
    const registro = gastos.find(g => g.id === id);
    const fotoLimpia = registro ? limpiarDataUrlImagen(registro.fotoTicket) : null;
    if (!fotoLimpia) return;

    const nombreLimpio = registro.concepto
        .toLowerCase()
        .replace(/[^a-z0-9]+/gi, '-')
        .replace(/^-|-$/g, '') || 'comprobante';

    ticketVisorActual = {
        dataUrl: fotoLimpia,
        nombreArchivo: `ticket-${nombreLimpio}-${registro.id}.jpg`
    };

    document.getElementById('titulo-visor-ticket').textContent = registro.concepto;
    document.getElementById('img-visor-completo').src = fotoLimpia;
    document.getElementById('modal-visor-ticket').present();
}

async function descargarTicketActual() {
    if (!ticketVisorActual.dataUrl) return;

    // Evita fallos con registros de prueba que tengan cadenas truncadas ("...")
    if (!ticketVisorActual.dataUrl.startsWith('data:image/') || ticketVisorActual.dataUrl.endsWith('...')) {
        mostrarToast('Este registro de prueba no contiene una fotografía válida.', 'warning');
        return;
    }

    try {
        const respuesta = await fetch(ticketVisorActual.dataUrl);
        const blob = await respuesta.blob();
        const urlTemporal = URL.createObjectURL(blob);

        const enlace = document.createElement('a');
        enlace.href = urlTemporal;
        enlace.download = ticketVisorActual.nombreArchivo;
        document.body.appendChild(enlace);
        enlace.click();
        document.body.removeChild(enlace);

        setTimeout(() => URL.revokeObjectURL(urlTemporal), 1000);
        mostrarToast('Comprobante descargado.', 'success');
    } catch (error) {
        mostrarToast('No se pudo procesar la imagen para descargar.', 'danger');
    }
}