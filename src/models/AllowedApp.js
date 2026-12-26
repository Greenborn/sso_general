const db = require('../config/database');

class AllowedApp {
  /**
   * Verifica si una URL está permitida
   */
  static async isUrlAllowed(url) {
    try {
      const apps = await db('allowed_apps')
        .where({ is_active: true })
        .select('allowed_redirect_urls');
      
      for (const app of apps) {
        const urls = JSON.parse(app.allowed_redirect_urls);
        if (this.matchesUrl(url, urls)) {
          return true;
        }
      }
      
      return false;
    } catch (error) {
      console.error('Error verificando URL permitida:', error);
      return false;
    }
  }

  /**
   * Obtiene el app_id de la aplicación que permite una URL
   */
  static async getAppIdByUrl(url) {
    try {
      const apps = await db('allowed_apps')
        .where({ is_active: true })
        .select('app_id', 'allowed_redirect_urls');
      
      for (const app of apps) {
        const urls = JSON.parse(app.allowed_redirect_urls);
        if (this.matchesUrl(url, urls)) {
          return app.app_id;
        }
      }
      
      return null;
    } catch (error) {
      console.error('Error obteniendo app_id por URL:', error);
      return null;
    }
  }

  /**
   * Verifica si una URL está en la lista: solo coincidencia exacta.
   * Los comodines están prohibidos: una URL o entrada con "*" nunca coincide
   */
  static matchesUrl(url, allowedUrls) {
    return typeof url === 'string' &&
      !url.includes('*') &&
      Array.isArray(allowedUrls) &&
      allowedUrls.includes(url);
  }

  /**
   * Lanza un error si la lista de URLs no es válida o contiene comodines
   */
  static assertValidUrls(urls) {
    if (!Array.isArray(urls) || !urls.every(url => typeof url === 'string')) {
      throw new Error('Las URLs permitidas deben ser una lista de cadenas');
    }

    const conComodin = urls.filter(url => url.includes('*'));
    if (conComodin.length > 0) {
      throw new Error(`No se permiten comodines (*) en las URLs de redirección: ${conComodin.join(', ')}`);
    }
  }

  /**
   * Busca una app por nombre
   */
  static async findByName(name) {
    const app = await db('allowed_apps')
      .where({ app_name: name })
      .first();
    
    if (app && app.allowed_redirect_urls) {
      app.allowed_redirect_urls = JSON.parse(app.allowed_redirect_urls);
    }
    
    return app;
  }

  /**
   * Lista todas las apps activas
   */
  static async findAllActive() {
    const apps = await db('allowed_apps')
      .where({ is_active: true })
      .orderBy('app_name');
    
    return apps.map(app => ({
      ...app,
      allowed_redirect_urls: JSON.parse(app.allowed_redirect_urls)
    }));
  }

  /**
   * Crea una nueva app permitida
   */
  static async create(appData) {
    this.assertValidUrls(appData.urls);

    const data = {
      app_name: appData.name,
      allowed_redirect_urls: JSON.stringify(appData.urls),
      is_active: true
    };

    const [id] = await db('allowed_apps').insert(data);
    return this.findById(id);
  }

  /**
   * Busca una app por ID
   */
  static async findById(id) {
    const app = await db('allowed_apps')
      .where({ id })
      .first();
    
    if (app && app.allowed_redirect_urls) {
      app.allowed_redirect_urls = JSON.parse(app.allowed_redirect_urls);
    }
    
    return app;
  }

  /**
   * Busca una app por app_id (string)
   */
  static async findByAppId(appId) {
    const app = await db('allowed_apps')
      .where({ app_id: appId })
      .first();
    
    if (app && app.allowed_redirect_urls) {
      app.allowed_redirect_urls = JSON.parse(app.allowed_redirect_urls);
    }
    
    return app;
  }

  /**
   * Actualiza las URLs permitidas de una app
   */
  static async updateUrls(id, urls) {
    this.assertValidUrls(urls);

    await db('allowed_apps')
      .where({ id })
      .update({
        allowed_redirect_urls: JSON.stringify(urls),
        updated_at: db.fn.now()
      });
    
    return this.findById(id);
  }

  /**
   * Activa/desactiva una app
   */
  static async setActive(id, isActive) {
    await db('allowed_apps')
      .where({ id })
      .update({
        is_active: isActive,
        updated_at: db.fn.now()
      });
  }
}

module.exports = AllowedApp;
