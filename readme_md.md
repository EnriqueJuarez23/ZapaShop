# 👟 ZapaShop

Aplicación web full-stack de tienda de calzado y *sneakers* desarrollada con **NestJS**, **Handlebars (`.hbs`)**, **Tailwind CSS**, **SweetAlert2** y **JavaScript** en el frontend. Incluye experiencia de compra completa, panel de administración, control dinámico de temáticas visuales, autenticación reforzada y asistente de soporte.

## ✨ Características principales

* **Catálogo y compra:** Exploración de modelos con filtrado por categoría y búsqueda, selección de talla, control de stock en tiempo real, carrito persistente (`localStorage`), opciones de envío a domicilio o retiro en sucursal e historial de pedidos.
* **Panel de administración (`/admin`):** Gestión de inventario (crear, editar, activar/desactivar y eliminar productos), seguimiento de estatus de pedidos y control global de temáticas.
* **Temáticas dinámicas:** Alternancia entre modo **Normal / Oscuro**, **Halloween** y **Navidad** sincronizada con el servidor para todos los dispositivos.
* **Seguridad y autenticación:**
  * Inicio de sesión y registro por **correo electrónico** y contraseña.
  * **CAPTCHA visual en ventana emergente (SweetAlert2)** utilizando imágenes locales servidas desde `/public/img/captcha/` (seleccionar 2 imágenes de la categoría solicitada, con botón de refresco y contador en vivo).
  * **Verificación de cuenta** por código de 6 dígitos al correo electrónico.
  * **Autenticación Multifactor (MFA)**, bloqueo ante intentos fallidos y cierre automático de sesión por inactividad.
* **Asistente virtual (Chatbot):** Soporte integrado con consulta de pedidos, información de sucursales/cambios/envíos y derivación a asesor.
* **Accesibilidad:** Módulo dedicado (`/accesibilidad.js`) para ajustes visuales y de navegación.

## 🛠️ Tecnologías utilizadas

* **Backend:** Node.js, NestJS, TypeScript
* **Frontend:** Handlebars (`.hbs`), HTML5, CSS3, JavaScript (Vanilla), Tailwind CSS, SweetAlert2, Lucide Icons
* **Assets estáticos:** Imágenes locales en `public/img/` y `public/img/captcha/`

## 📁 Estructura general del proyecto

```text
├── public/
│   ├── app.js              # Lógica de catálogo, carrito, auth, CAPTCHA modal, temas y chatbot
│   ├── accesibilidad.js    # Utilidades de accesibilidad
│   └── img/
│       └── captcha/        # Imágenes locales para los retos visuales del CAPTCHA
├── src/                    # Módulos, controladores y servicios de NestJS
├── views/                  # Plantillas Handlebars (.hbs), incluyendo perfil.hbs y admin.hbs
└── package.json
```

## 🚀 Instalación y ejecución

1. Clona el repositorio e instala las dependencias:

```bash
npm install
```

2. Ejecuta el servidor en modo desarrollo:

```bash
npm run start:dev
```

3. Abre la aplicación en tu navegador:

```text
http://localhost:3000
```

## 📜 Scripts disponibles

```bash
# Desarrollo con recarga automática
npm run start:dev

# Compilar para producción
npm run build

# Ejecutar en producción
npm run start:prod

# Pruebas unitarias y e2e
npm run test
npm run test:e2e
```

## 📄 Licencia

Este proyecto utiliza la licencia [MIT](LICENSE).