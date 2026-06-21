# V9 - Plantillas demostrativas con variables

Esta versión permite usar plantillas ya cargadas para documentos y firmas/VB cuando todavía no existe una firma real aplicada.

## Principio de seguridad

Las firmas faltantes se renderizan como **DEMO / SIN VALIDEZ LEGAL** y no se insertan en `firmas_solicitud`. No suplantan una aprobación real; solo demuestran la capacidad del motor de variables.

## Variables de documento

`{{codigo_solicitud}}`, `{{documento}}`, `{{documento_codigo}}`, `{{nombre_completo}}`, `{{nombres}}`, `{{apellidos}}`, `{{dni}}`, `{{email}}`, `{{telefono}}`, `{{codigo_estudiante}}`, `{{programa}}`, `{{facultad}}`, `{{semestre}}`, `{{ciclo}}`, `{{plan}}`, `{{campus}}`, `{{fecha}}`, `{{fecha_larga}}`, `{{codigo_verificacion}}`, `{{watermark}}`, `{{sistema}}`.

## Variables de firma/VB/consejo

`{{firma_nombre}}`, `{{firma_cargo}}`, `{{firma_unidad}}`, `{{firma_tipo}}`, `{{firma_modo}}`, `{{firma_sello}}`, `{{firma_codigo}}`, `{{fecha_firma}}`, `{{demo_estado}}`.

## Configuración

En `Admin > Configuración` cada firmante tiene una plantilla demo y un interruptor para usarla cuando falte la firma real.

Parámetros del sistema:

- `demo_documents_enabled`
- `demo_signatures_enabled`
- `demo_watermark`
