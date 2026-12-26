/**
 * Migración: Agregar app_id a sessions
 * Identifica la app que originó el login para aplicar su configuración de privacidad.
 * Las sesiones anteriores quedan en null y solo reciben el id del usuario.
 */
exports.up = function(knex) {
  return knex.schema.table('sessions', function(table) {
    table.string('app_id', 255).nullable();
  });
};

exports.down = function(knex) {
  return knex.schema.table('sessions', function(table) {
    table.dropColumn('app_id');
  });
};
