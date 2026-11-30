import { Controller, Get, Render, Post, Body, Query, Param, Delete, Req } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import * as nodemailer from 'nodemailer';

let halloweenGlobal = false;
let navidadGlobal = false;

interface UsuarioRecord {
  id: number;
  nombre: string;
  email: string;
  password: string; // Formato "salt:hash"
  rol: 'admin' | 'cliente';
  verificado: boolean;
  codigoVerificacion?: string | null;
  mfaHabilitado: boolean;
  codigoMFA?: string | null;
  mfaExpiraEn?: number | null;
  intentosFallidos: number;
  bloqueadoHasta: number | null;
  ultimoAcceso?: number | null;
}

@Controller()
export class AppController {
  private readonly filePath = path.join(__dirname, '..', 'zapatos.json');
  private readonly userFilePath = path.join(__dirname, '..', 'usuarios.json');

  private readonly MAX_INTENTOS = 3;
  private readonly DURACION_BLOQUEO_MS = 60 * 1000; // 1 minuto
  private readonly DURACION_MFA_MS = 3 * 60 * 1000; // 3 minutos
  private readonly SESSION_TIMEOUT_MS = 2 * 60 * 1000; // 2 minutos

  private readonly transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: {
      user: process.env.MAIL_USER,
      pass: process.env.MAIL_PASS,
    },
  });

  private hashPassword(password: string): string {
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(password, salt, 64).toString('hex');
    return `${salt}:${derived}`;
  }

  private verifyPassword(password: string, storedHash: string): boolean {
    if (!storedHash || !storedHash.includes(':')) {
      return password === storedHash;
    }
    const [salt, keyHex] = storedHash.split(':');
    const derived = crypto.scryptSync(password, salt, 64);
    const keyBuffer = Buffer.from(keyHex, 'hex');
    if (derived.length !== keyBuffer.length) return false;
    return crypto.timingSafeEqual(derived, keyBuffer);
  }

  private async enviarCorreoCodigo(
    destinatario: string,
    asunto: string,
    titulo: string,
    codigo: string,
    descripcion: string,
  ) {
    if (!process.env.MAIL_USER || !process.env.MAIL_PASS) {
      console.warn(`[ZapaShop Auth] Faltan MAIL_USER/MAIL_PASS en .env. Código (${titulo}) para ${destinatario}: ${codigo}`);
      return;
    }

    await this.transporter.sendMail({
      from: `"ZapaShop Seguridad" <${process.env.MAIL_USER}>`,
      to: destinatario,
      subject: asunto,
      html: `
        <div style="font-family: Arial, sans-serif; background: #0b132b; color: #ffffff; padding: 24px; border-radius: 16px; max-width: 480px; margin: auto;">
          <h2 style="color: #f472b6; margin-top: 0;">ZapaShop — ${titulo}</h2>
          <p style="color: #cbd5e1; font-size: 14px;">${descripcion}</p>
          <div style="background: #161f33; border: 2px solid #d946ef; border-radius: 12px; padding: 16px; text-align: center; margin: 20px 0;">
            <span style="font-size: 28px; font-weight: 900; letter-spacing: 6px; color: #ffffff;">${codigo}</span>
          </div>
          <p style="color: #94a3b8; font-size: 12px;">Si no solicitaste este código, ignora este mensaje.</p>
        </div>
      `,
    });
  }

  private leerBaseDeDatos() {
    if (!fs.existsSync(this.filePath)) return [];
    try {
      const data = fs.readFileSync(this.filePath, 'utf8');
      return JSON.parse(data || '[]');
    } catch {
      return [];
    }
  }

  private guardarBaseDeDatos(data: any) {
    fs.writeFileSync(this.filePath, JSON.stringify(data, null, 2));
  }

  private leerUsuarios(): UsuarioRecord[] {
    if (!fs.existsSync(this.userFilePath)) return [];
    try {
      const data = fs.readFileSync(this.userFilePath, 'utf8');
      const parsed = JSON.parse(data || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private guardarUsuarios(usuarios: UsuarioRecord[]) {
    fs.writeFileSync(this.userFilePath, JSON.stringify(usuarios, null, 2));
  }

  private generarCodigo6Digitos(): string {
    return Math.floor(100000 + Math.random() * 900000).toString();
  }

  private validarCaptchaServidor(retoId?: any, seleccion?: any): boolean {
    if (!Array.isArray(seleccion) || seleccion.length !== 2) return false;
    const setSel = new Set(seleccion.map((x: any) => String(x)));

    const validosPorReto: Record<string, string[]> = {
      SNEAKERS: ['snk1', 'snk2', 'snk3'],
      BOTAS: ['bot1', 'bot2', 'bot3'],
    };

    const permitidos = validosPorReto[String(retoId || '').toUpperCase()];
    if (!permitidos) return false;

    return Array.from(setSel).every((id) => permitidos.includes(id));
  }

  private sanitizarUsuario(usuario: UsuarioRecord) {
    return {
      id: usuario.id,
      nombre: usuario.nombre,
      email: usuario.email,
      rol: usuario.rol,
      verificado: usuario.verificado,
      mfaHabilitado: usuario.mfaHabilitado,
      ultimoAcceso: usuario.ultimoAcceso ?? null,
    };
  }

  private esCorreoAdmin(email?: string): boolean {
    const e = String(email || '').trim().toLowerCase();
    const mailEnv = String(process.env.MAIL_USER || '').trim().toLowerCase();
    return e.endsWith('@zapashop.com') || (mailEnv !== '' && e === mailEnv);
  }

  private validarSesionActiva(email?: string): { valida: boolean; motivo?: string; usuario?: UsuarioRecord } {
    const emailLimpio = String(email || '').trim().toLowerCase();
    if (!emailLimpio) {
      return { valida: false, motivo: 'Sesión no identificada.' };
    }
    const usuarios = this.leerUsuarios();
    const usuario = usuarios.find((u) => u.email.toLowerCase() === emailLimpio);
    if (!usuario) {
      return { valida: false, motivo: 'Usuario no encontrado.' };
    }
    if (!usuario.verificado) {
      return { valida: false, motivo: 'Cuenta no verificada.' };
    }
    if (!usuario.ultimoAcceso || Date.now() - usuario.ultimoAcceso > this.SESSION_TIMEOUT_MS) {
      return { valida: false, motivo: 'Tu sesión expiró por inactividad (2 minutos). Inicia sesión nuevamente.' };
    }
    return { valida: true, usuario };
  }

  // --- RUTAS DE VISTAS ---
  @Get()
  @Render('index')
  getHome(@Req() req: any) {
    return { user: req.user || null };
  }

  @Get('catalogo')
  @Render('catalogo')
  getCatalogo() {
    return {};
  }

  @Get('carrito')
  @Render('carrito')
  getCarrito() {
    return {};
  }

  @Get('perfil')
  @Render('perfil')
  getPerfil() {
    return {};
  }

  @Get('admin')
  @Render('admin')
  getAdmin(@Query('email') email?: string) {
    const emailLimpio = (email || '').trim().toLowerCase();
    const sesion = this.validarSesionActiva(emailLimpio);
    if (!this.esCorreoAdmin(emailLimpio) || !sesion.valida) {
      return { error: 'Acceso denegado: requiere sesión activa de administrador.' };
    }
    return { email: emailLimpio };
  }

  // --- API DE ZAPATOS ---
  @Get('api/zapatos')
  getZapatos(@Query('q') query?: string, @Query('categoria') categoria?: string) {
    let zapatos = this.leerBaseDeDatos();
    if (categoria && categoria !== 'Todos') {
      zapatos = zapatos.filter((z: any) => z.categoria.toLowerCase() === categoria.toLowerCase());
    }
    if (query) {
      const q = query.toLowerCase();
      zapatos = zapatos.filter((z: any) => z.nombre.toLowerCase().includes(q));
    }
    return zapatos;
  }

  @Post('api/zapatos')
  crearZapato(@Body() nuevoZapato: any, @Query('email') emailQuery?: string) {
    const emailAdmin = String(nuevoZapato?.adminEmail || emailQuery || '').trim().toLowerCase();
    const sesion = this.validarSesionActiva(emailAdmin);
    if (!this.esCorreoAdmin(emailAdmin) || !sesion.valida) {
      return { success: false, message: 'No autorizado para crear productos.' };
    }

    const zapatos = this.leerBaseDeDatos();
    const nuevo = {
      id: Date.now(),
      nombre: nuevoZapato.nombre,
      precio: Number(nuevoZapato.precio),
      categoria: nuevoZapato.categoria,
      img: nuevoZapato.img,
      stock: Number(nuevoZapato.stock || 10),
    };
    zapatos.push(nuevo);
    this.guardarBaseDeDatos(zapatos);
    return { success: true, zapato: nuevo };
  }

  @Delete('api/zapatos/:id')
  eliminarZapato(@Param('id') id: string, @Query('email') emailQuery?: string) {
    const emailAdmin = String(emailQuery || '').trim().toLowerCase();
    const sesion = this.validarSesionActiva(emailAdmin);
    if (!this.esCorreoAdmin(emailAdmin) || !sesion.valida) {
      return { success: false, message: 'No autorizado para eliminar productos.' };
    }

    let zapatos = this.leerBaseDeDatos();
    zapatos = zapatos.filter((z: any) => String(z.id) !== String(id));
    this.guardarBaseDeDatos(zapatos);
    return { success: true };
  }

  // --- API DE AUTENTICACIÓN, VERIFICACIÓN Y MFA ---
  @Post('api/register')
  async registrarUsuario(@Body() nuevoUsuario: any) {
    const usuarios = this.leerUsuarios();
    const emailNormalizado = String(nuevoUsuario.email || '').trim().toLowerCase();
    const nombreLimpio = String(nuevoUsuario.nombre || '').trim();
    const passwordLimpio = String(nuevoUsuario.password || '');

if (!this.validarCaptchaServidor(nuevoUsuario?.captchaRetoId, nuevoUsuario?.captchaSeleccion)) {
  return { success: false, message: 'CAPTCHA visual inválido. Selecciona las 2 imágenes correctas.' };
}

    if (!nombreLimpio || !emailNormalizado || !passwordLimpio) {
      return { success: false, message: 'Completa nombre, correo y contraseña.' };
    }

    const existe = usuarios.find((u) => u.email.toLowerCase() === emailNormalizado);
    if (existe) {
      return { success: false, message: 'El correo ya está registrado.' };
    }

    const esAdminZapaShop = emailNormalizado.endsWith('@zapashop.com');
    const codigoVerificacion = esAdminZapaShop ? null : this.generarCodigo6Digitos();
    const rol: 'admin' | 'cliente' = this.esCorreoAdmin(emailNormalizado) ? 'admin' : 'cliente';

    const registro: UsuarioRecord = {
      id: Date.now(),
      nombre: nombreLimpio,
      email: emailNormalizado,
      password: this.hashPassword(passwordLimpio),
      rol,
      verificado: esAdminZapaShop ? true : false,
      codigoVerificacion,
      mfaHabilitado: esAdminZapaShop ? false : true,
      codigoMFA: null,
      mfaExpiraEn: null,
      intentosFallidos: 0,
      bloqueadoHasta: null,
      ultimoAcceso: null,
    };

    usuarios.push(registro);
    this.guardarUsuarios(usuarios);

    if (esAdminZapaShop) {
      return {
        success: true,
        requiereVerificacion: false,
        email: emailNormalizado,
        message: 'Cuenta de administrador @zapashop.com creada y verificada. Ya puedes iniciar sesión.',
      };
    }

    try {
      await this.enviarCorreoCodigo(
        emailNormalizado,
        'Verifica tu cuenta en ZapaShop',
        'Verificación de Cuenta',
        codigoVerificacion!,
        'Usa este código de 6 dígitos para activar tu cuenta de ZapaShop:',
      );
    } catch (error) {
      console.error('Error enviando correo de verificación:', error);
      return {
        success: false,
        message: 'No se pudo enviar el correo de verificación. Verifica MAIL_USER y MAIL_PASS en .env.',
      };
    }

    return {
      success: true,
      requiereVerificacion: true,
      email: emailNormalizado,
      message: 'Cuenta creada. Te enviamos un código de 6 dígitos a tu correo para verificarla.',
    };
  }
  @Post('api/verify-account')
  verificarCuenta(@Body() payload: { email: string; codigo: string }) {
    const usuarios = this.leerUsuarios();
    const emailNormalizado = String(payload.email || '').trim().toLowerCase();
    const codigoIngresado = String(payload.codigo || '').trim();

    const idx = usuarios.findIndex((u) => u.email.toLowerCase() === emailNormalizado);
    if (idx === -1) {
      return { success: false, message: 'Usuario no encontrado.' };
    }

    const usuario = usuarios[idx];
    if (usuario.verificado) {
      return { success: true, message: 'Tu cuenta ya estaba verificada.' };
    }

    if (!usuario.codigoVerificacion || usuario.codigoVerificacion !== codigoIngresado) {
      return { success: false, message: 'Código de verificación incorrecto.' };
    }

    usuario.verificado = true;
    usuario.codigoVerificacion = null;
    usuarios[idx] = usuario;
    this.guardarUsuarios(usuarios);

    return { success: true, message: '¡Cuenta verificada correctamente! Ya puedes iniciar sesión.' };
  }

  @Post('api/login')
  async loginUsuario(@Body() credenciales: any) {
    const usuarios = this.leerUsuarios();
    const emailNormalizado = String(credenciales.email || '').trim().toLowerCase();
    const passwordIngresado = String(credenciales.password || '');
    const ahora = Date.now();

if (!this.validarCaptchaServidor(credenciales?.captchaRetoId, credenciales?.captchaSeleccion)) {
  return { success: false, message: 'CAPTCHA visual inválido. Selecciona las 2 imágenes correctas.' };
}

    const idx = usuarios.findIndex((u) => u.email.toLowerCase() === emailNormalizado);
    if (idx === -1) {
      return { success: false, message: 'Credenciales incorrectas o usuario no registrado.' };
    }

    const usuario = usuarios[idx];

    if (usuario.bloqueadoHasta && ahora < usuario.bloqueadoHasta) {
      const segundosRestantes = Math.ceil((usuario.bloqueadoHasta - ahora) / 1000);
      return {
        success: false,
        bloqueado: true,
        segundosRestantes,
        message: `Cuenta bloqueada temporalmente por seguridad. Intenta de nuevo en ${segundosRestantes} segundos.`,
      };
    }

    if (usuario.bloqueadoHasta && ahora >= usuario.bloqueadoHasta) {
      usuario.bloqueadoHasta = null;
      usuario.intentosFallidos = 0;
    }

    if (!this.verifyPassword(passwordIngresado, usuario.password)) {
      const nuevosIntentos = (usuario.intentosFallidos || 0) + 1;
      usuario.intentosFallidos = nuevosIntentos;

      if (nuevosIntentos >= this.MAX_INTENTOS) {
        usuario.bloqueadoHasta = ahora + this.DURACION_BLOQUEO_MS;
        usuario.intentosFallidos = 0;
        usuarios[idx] = usuario;
        this.guardarUsuarios(usuarios);

        return {
          success: false,
          bloqueado: true,
          segundosRestantes: Math.ceil(this.DURACION_BLOQUEO_MS / 1000),
          message: `Has alcanzado el límite de ${this.MAX_INTENTOS} intentos fallidos. Cuenta bloqueada por 1 minuto.`,
        };
      }

      usuarios[idx] = usuario;
      this.guardarUsuarios(usuarios);
      const restantes = this.MAX_INTENTOS - nuevosIntentos;

      return {
        success: false,
        intentosRestantes: restantes,
        message: `Contraseña incorrecta. Te quedan ${restantes} intento(s) antes del bloqueo temporal.`,
      };
    }

    usuario.intentosFallidos = 0;
    usuario.bloqueadoHasta = null;

      if (usuario.email.toLowerCase().endsWith('@zapashop.com')) {
         usuario.verificado = true;
         usuario.codigoVerificacion = null;
         usuario.mfaHabilitado = false;
         usuario.ultimoAcceso = ahora;
         usuarios[idx] = usuario;
         this.guardarUsuarios(usuarios);

      return {
        success: true,
        message: 'Bienvenido Administrador',
        usuario: this.sanitizarUsuario(usuario),
      };
    }

    if (usuario.mfaHabilitado !== false) {
      const codigoMFA = this.generarCodigo6Digitos();
      usuario.codigoMFA = codigoMFA;
      usuario.mfaExpiraEn = ahora + this.DURACION_MFA_MS;
      usuarios[idx] = usuario;
      this.guardarUsuarios(usuarios);

      await this.enviarCorreoCodigo(
        usuario.email,
        'Código MFA de acceso — ZapaShop',
        'Autenticación Multifactor (MFA)',
        codigoMFA,
        'Ingresa este código de 6 dígitos (válido por 3 minutos) para completar tu inicio de sesión:',
      );

      return {
        success: false,
        requiereMFA: true,
        email: usuario.email,
        message: 'Te enviamos un código MFA de 6 dígitos a tu correo para completar el acceso.',
      };
    }

    usuario.ultimoAcceso = ahora;
    usuarios[idx] = usuario;
    this.guardarUsuarios(usuarios);

    return {
      success: true,
      message: 'Bienvenido',
      usuario: this.sanitizarUsuario(usuario),
    };
  }

  @Post('api/verify-mfa')
  verificarMFA(@Body() payload: { email: string; codigo: string }) {
    const usuarios = this.leerUsuarios();
    const emailNormalizado = String(payload.email || '').trim().toLowerCase();
    const codigoIngresado = String(payload.codigo || '').trim();
    const ahora = Date.now();

    const idx = usuarios.findIndex((u) => u.email.toLowerCase() === emailNormalizado);
    if (idx === -1) {
      return { success: false, message: 'Usuario no encontrado.' };
    }

    const usuario = usuarios[idx];

    if (!usuario.codigoMFA || !usuario.mfaExpiraEn || ahora > usuario.mfaExpiraEn) {
      usuario.codigoMFA = null;
      usuario.mfaExpiraEn = null;
      usuarios[idx] = usuario;
      this.guardarUsuarios(usuarios);
      return { success: false, message: 'El código MFA ha expirado. Inicia sesión nuevamente.' };
    }

    if (usuario.codigoMFA !== codigoIngresado) {
      return { success: false, message: 'Código MFA incorrecto.' };
    }

    usuario.codigoMFA = null;
    usuario.mfaExpiraEn = null;
    usuario.ultimoAcceso = ahora;
    usuarios[idx] = usuario;
    this.guardarUsuarios(usuarios);

    return {
      success: true,
      message: 'Autenticación MFA exitosa.',
      usuario: this.sanitizarUsuario(usuario),
    };
  }

  @Post('api/session-ping')
  sessionPing(@Body() payload: { email: string }) {
    const usuarios = this.leerUsuarios();
    const emailNormalizado = String(payload.email || '').trim().toLowerCase();
    const ahora = Date.now();

    const idx = usuarios.findIndex((u) => u.email.toLowerCase() === emailNormalizado);
    if (idx === -1) {
      return { success: false, expirada: true, message: 'Sesión no válida.' };
    }

    const usuario = usuarios[idx];
    if (usuario.ultimoAcceso && ahora - usuario.ultimoAcceso > this.SESSION_TIMEOUT_MS) {
      usuario.ultimoAcceso = null;
      usuarios[idx] = usuario;
      this.guardarUsuarios(usuarios);
      return { success: false, expirada: true, message: 'Sesión expirada por inactividad.' };
    }

    usuario.ultimoAcceso = ahora;
    usuarios[idx] = usuario;
    this.guardarUsuarios(usuarios);
    return { success: true, expirada: false };
  }

@Get('api/tema-halloween')
  getTemaHalloween() {
    return { activo: halloweenGlobal };
  }

  @Post('api/tema-halloween')
  setTemaHalloween(@Body() body: { activo: boolean; email?: string }) {
    const emailAdmin = String(body?.email || '').trim().toLowerCase();
    const sesion = this.validarSesionActiva(emailAdmin);
    if (!this.esCorreoAdmin(emailAdmin) || !sesion.valida) {
      return { success: false, message: 'Solo un administrador con sesión activa puede cambiar el tema.' };
    }
    halloweenGlobal = Boolean(body.activo);
    if (halloweenGlobal) navidadGlobal = false;
    return { success: true, activo: halloweenGlobal };
  }

@Get('api/tema-navidad')
  getTemaNavidad() {
    return { activo: navidadGlobal };
  }

  @Post('api/tema-navidad')
  setTemaNavidad(@Body() body: { activo: boolean; email?: string }) {
    const emailAdmin = String(body?.email || '').trim().toLowerCase();
    const sesion = this.validarSesionActiva(emailAdmin);
    if (!this.esCorreoAdmin(emailAdmin) || !sesion.valida) {
      return { success: false, message: 'Solo un administrador con sesión activa puede cambiar el tema.' };
    }
    navidadGlobal = Boolean(body.activo);
    if (navidadGlobal) halloweenGlobal = false;
    return { success: true, activo: navidadGlobal };
  }
}
