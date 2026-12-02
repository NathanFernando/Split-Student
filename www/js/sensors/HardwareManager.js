class HardwareManager {
    static watchIdAcelerometro = null;
    static intervaloProximidad = null;
    static ultimaAgitacion = 0;
    static estadoPrevioProximidad = false;
    static ultimoCambioProximidad = 0;

    // Inicializa ambos sensores cuando Cordova dispara 'deviceready'
    static inicializarSensores(callbacks) {
        if (!window.cordova) {
            console.warn('Entorno navegador detectado: los sensores nativos se probarán en dispositivo físico.');
            return;
        }

        this.iniciarAcelerometro(callbacks.onShake);
        this.iniciarSensorProximidad(callbacks.onProximidadCambio);
    }

    // =========================================================
    // SENSOR 1: ACELERÓMETRO (Gesto de agitación / Shake)
    // =========================================================
    static iniciarAcelerometro(onShakeCallback) {
        if (!navigator.accelerometer) {
            console.warn('Plugin de acelerómetro no disponible en este dispositivo.');
            return;
        }

        let ultimoX = null, ultimoY = null, ultimoZ = null;
        const UMBRAL_AGITACION = 18; // Sensibilidad del movimiento (m/s²)

        this.watchIdAcelerometro = navigator.accelerometer.watchAcceleration(
            (aceleracion) => {
                if (ultimoX !== null) {
                    const deltaX = Math.abs(ultimoX - aceleracion.x);
                    const deltaY = Math.abs(ultimoY - aceleracion.y);
                    const deltaZ = Math.abs(ultimoZ - aceleracion.z);

                    if ((deltaX + deltaY + deltaZ) > UMBRAL_AGITACION) {
                        const ahora = Date.now();
                        // Evita disparos múltiples en menos de 2 segundos
                        if (ahora - this.ultimaAgitacion > 2000) {
                            this.ultimaAgitacion = ahora;
                            if (typeof onShakeCallback === 'function') {
                                onShakeCallback(aceleracion);
                            }
                        }
                    }
                }
                ultimoX = aceleracion.x;
                ultimoY = aceleracion.y;
                ultimoZ = aceleracion.z;
            },
            (error) => console.error('Error leyendo acelerómetro:', error),
            { frequency: 250 } // Lectura cada 250 ms
        );
    }

    // =========================================================
// SENSOR 2: SENSOR DE PROXIMIDAD (Modo Privacidad Rápida)
// =========================================================
static iniciarSensorProximidad(onProximidadCallback) {
    const INTERVALO_SONDEO = 100;
    const ANTIRREBOTE = 600;
    const UMBRAL_CM = 5; // Detecta la mano hasta a 5 cm sin tocar el cristal

    const procesarEstado = (cercaAhora) => {
        const ahora = Date.now();
        if (cercaAhora && !this.estadoPrevioProximidad &&
            (ahora - this.ultimoCambioProximidad > ANTIRREBOTE)) {
            this.ultimoCambioProximidad = ahora;
            if (typeof onProximidadCallback === 'function') {
                onProximidadCallback();
            }
        }
        this.estadoPrevioProximidad = cercaAhora;
    };

    if (window.SensorManager) {
        const iniciarLectura = () => {
            try {
                window.SensorManager.start(
                    (data) => {
                        // data.proximity devuelve la distancia en centímetros (0 = pegado, >=5 = lejos)
                        if (data && typeof data.proximity === 'number') {
                            procesarEstado(data.proximity < UMBRAL_CM);
                        }
                    },
                    (err) => console.error('Error en SensorManager:', err),
                    { sensor: 'PROXIMITY', delay: INTERVALO_SONDEO }
                );
            } catch (e) {
                console.error(e);
            }
        };

        iniciarLectura();

        document.addEventListener('resume', () => {
            this.estadoPrevioProximidad = false;
            iniciarLectura();
        }, false);

        document.addEventListener('pause', () => {
            try { window.SensorManager.stop(); } catch (e) { /* nada */ }
        }, false);
    }
}

    // =========================================================
    // COMPONENTE ADICIONAL: CÁMARA NATIVA (Captura de Ticket)
    // =========================================================
    static capturarComprobante() {
        return new Promise((resolve, reject) => {
            if (!navigator.camera) {
                reject(new Error('La cámara nativa solo está disponible en el dispositivo móvil.'));
                return;
            }

            navigator.camera.getPicture(
                (imagenBase64) => {
                    const dataUrl = `data:image/jpeg;base64,${imagenBase64}`;
                    resolve(dataUrl);
                },
                (mensajeError) => {
                    reject(new Error(`Captura cancelada o fallida: ${mensajeError}`));
                },
                {
                    quality: 50, // Comprime calidad para envío rápido JSON a MySQL
                    destinationType: Camera.DestinationType.DATA_URL,
                    sourceType: Camera.PictureSourceType.CAMERA,
                    encodingType: Camera.EncodingType.JPEG,
                    targetWidth: 800,
                    targetHeight: 800,
                    correctOrientation: true
                }
            );
        });
    }
}