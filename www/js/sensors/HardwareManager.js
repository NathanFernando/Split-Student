class HardwareManager {
    static watchIdAcelerometro = null;
    static intervaloProximidad = null;
    static ultimaAgitacion = 0;
    static estadoPrevioProximidad = false;
    static ultimoCambioProximidad = 0;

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

        // Parámetros ajustables:
        const UMBRAL_AGITACION = 22;   // Menor = más sensible (12-15 suave | 18 normal | 22+ fuerte)
        const FRECUENCIA_MS = 150;     // Intervalo de lectura en ms (100-150 captura sacudidas rápidas)
        const COOLDOWN_MS = 2000;      // Tiempo mínimo entre activaciones (ms)

        let ultimoX = null, ultimoY = null, ultimoZ = null;

        this.watchIdAcelerometro = navigator.accelerometer.watchAcceleration(
            (aceleracion) => {
                if (ultimoX !== null) {
                    const deltaX = Math.abs(ultimoX - aceleracion.x);
                    const deltaY = Math.abs(ultimoY - aceleracion.y);
                    const deltaZ = Math.abs(ultimoZ - aceleracion.z);

                    if ((deltaX + deltaY + deltaZ) > UMBRAL_AGITACION) {
                        const ahora = Date.now();
                        if (ahora - this.ultimaAgitacion > COOLDOWN_MS) {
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
            { frequency: FRECUENCIA_MS }
        );
    }

    // =========================================================
    // SENSOR 2: SENSOR DE PROXIMIDAD (Modo Privacidad Rápida)
    // =========================================================
    static iniciarSensorProximidad(onProximidadCallback) {
        const INTERVALO_SONDEO = 50;
        const ANTIRREBOTE = 600;
        const LECTURAS_CERCANAS_PARA_ACTIVAR = 2;
        const LECTURAS_LEJANAS_PARA_LIBERAR = 3;
        let lecturasCercanas = 0;
        let lecturasLejanas = 0;
        let solicitudEnCurso = false;

        const procesarEstado = (cercaAhora) => {
            if (cercaAhora) {
                lecturasLejanas = 0;
                if (!this.estadoPrevioProximidad) {
                    lecturasCercanas++;
                    if (lecturasCercanas < LECTURAS_CERCANAS_PARA_ACTIVAR) {
                        return;
                    }

                    lecturasCercanas = 0;
                    const ahora = Date.now();
                    if (ahora - this.ultimoCambioProximidad > ANTIRREBOTE) {
                        this.ultimoCambioProximidad = ahora;
                        if (typeof onProximidadCallback === 'function') {
                            onProximidadCallback();
                        }
                    }
                }
                this.estadoPrevioProximidad = true;
                return;
            }

            lecturasCercanas = 0;
            if (this.estadoPrevioProximidad) {
                lecturasLejanas++;
                if (lecturasLejanas >= LECTURAS_LEJANAS_PARA_LIBERAR) {
                    this.estadoPrevioProximidad = false;
                    lecturasLejanas = 0;
                }
            }
        };

        const esCerca = (valor) => valor === true || valor === 1 || valor === 'true';

        if (navigator.proximity) {
            const activarSensor = () => {
                try { navigator.proximity.enableSensor(); } catch (e) { console.error(e); }
            };
            activarSensor();

            if (this.intervaloProximidad) clearInterval(this.intervaloProximidad);
            this.intervaloProximidad = setInterval(() => {
                if (solicitudEnCurso) return;
                solicitudEnCurso = true;
                navigator.proximity.getProximityState((estado) => {
                    solicitudEnCurso = false;
                    procesarEstado(esCerca(estado));
                });
            }, INTERVALO_SONDEO);

            document.addEventListener('resume', () => {
                this.estadoPrevioProximidad = false;
                lecturasCercanas = 0;
                lecturasLejanas = 0;
                activarSensor();
            }, false);

            document.addEventListener('pause', () => {
                try { navigator.proximity.disableSensor(); } catch (e) { /* nada */ }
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
                    quality: 50,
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