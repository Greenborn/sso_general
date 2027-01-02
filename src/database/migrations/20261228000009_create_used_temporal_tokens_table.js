/**
 * Migración: tokens temporales ya usados (un solo uso).
 * Debe ejecutarse antes de desplegar el código: sin la tabla /auth/login responde 503.
 */
exports.up = function(knex) {
  return knex.schema.createTable('used_temporal_tokens', function(table) {
    table.string('token_hash', 64).notNullable().primary();
    table.dateTime('expires_at').notNullable().index();
  });
};

exports.down = function(knex) {
  return knex.schema.dropTableIfExists('used_temporal_tokens');
};
