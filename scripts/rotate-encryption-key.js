#!/usr/bin/env node
/**
 * Rota AI_ENCRYPTION_KEY: descifra con la clave VIEJA todas las claves guardadas (IA, ClickUp, Telegram y sus bots,
 * conexiones de clientes, Google Ads, integraciones de Agentes y claves de ops_settings) y las vuelve a cifrar con la NUEVA. Pensado para ejecutarse al migrar a producción,
 * porque la clave de desarrollo estuvo en el historial de Git.
 *
 * Uso (dentro del contenedor, nunca en el host Windows):
 *
 *   # 1) Backup de la base de datos (obligatorio):
 *   docker exec kijutech_db pg_dump -U kijutech -d kijutech_db > backups/backup_pre_rotacion_YYYYMMDD.sql
 *
 *   # 2) Genera la clave nueva (64 caracteres hex):
 *   openssl rand -hex 32
 *
 *   # 3) Prueba en seco (no escribe nada; comprueba que TODO se puede descifrar y recifrar):
 *   docker exec -e OLD_AI_ENCRYPTION_KEY=<vieja> -e NEW_AI_ENCRYPTION_KEY=<nueva> kijutech_app \
 *     node scripts/rotate-encryption-key.js
 *
 *   # 4) Aplicar (todo en una transacción: o se rotan todas o ninguna):
 *   docker exec -e OLD_AI_ENCRYPTION_KEY=<vieja> -e NEW_AI_ENCRYPTION_KEY=<nueva> kijutech_app \
 *     node scripts/rotate-encryption-key.js --apply
 *
 *   # 5) Pon la clave nueva en .env (AI_ENCRYPTION_KEY) y reinicia la app:  docker compose up -d
 *
 * Variables: POSTGRES_URL (ya está en el contenedor), OLD_AI_ENCRYPTION_KEY, NEW_AI_ENCRYPTION_KEY.
 * Formato (igual que lib/ai/encryption.ts): AES-256-GCM; `encrypted` = hex(cifrado || etiqueta de
 * 16 bytes) e `iv` = hex(16 bytes).
 */
const crypto = require('crypto');
const postgres = require('postgres');

const ALGORITHM = 'aes-256-gcm';

// M9 (auditoría de seguridad, 11 dic 2026): antes solo cubría 4 columnas y, tras rotar, el resto quedaba indescifrable
// sin error. tests/seguridad-noche-11dic.test.ts falla si aparece una columna `*_encrypted` o un `encrypt(` que no esté
// aquí: al añadir un secreto cifrado nuevo, añádelo a una de estas tres listas.

// Columna cifrada + columna del IV. `pk` = clave primaria (por defecto `id`).
const TARGETS = [
  { table: 'ai_provider_settings', enc: 'api_key_encrypted', iv: 'api_key_iv' },
  { table: 'ai_provider_settings', enc: 'embedding_api_key_encrypted', iv: 'embedding_api_key_iv' },
  { table: 'ops_clickup_connections', enc: 'api_key_encrypted', iv: 'api_key_iv' },
  { table: 'ops_telegram_config', enc: 'bot_token_encrypted', iv: 'bot_token_iv' },
  { table: 'ops_telegram_bots', enc: 'bot_token_encrypted', iv: 'bot_token_iv' },
  { table: 'client_connections', enc: 'secret_encrypted', iv: 'secret_iv' },
  { table: 'ads_settings', enc: 'credentials_encrypted', iv: 'credentials_iv', pk: 'tenant_id' },
  { table: 'ads_settings', enc: 'developer_token_encrypted', iv: 'developer_token_iv', pk: 'tenant_id' },
  { table: 'ads_settings', enc: 'oauth_client_secret_encrypted', iv: 'oauth_client_secret_iv', pk: 'tenant_id' },
  { table: 'ads_settings', enc: 'oauth_refresh_token_encrypted', iv: 'oauth_refresh_token_iv', pk: 'tenant_id' },
  { table: 'ads_write_settings', enc: 'write_credentials_encrypted', iv: 'write_credentials_iv', pk: 'tenant_id' },
  { table: 'ads_lead_settings', enc: 'dm_key_encrypted', iv: 'dm_key_iv', pk: 'tenant_id' }
];

// Columnas de texto con un JSON `{ encrypted, iv }` (integraciones de Agentes).
const JSON_TARGETS = [
  { table: 'agt_integrations', col: 'credentials' },
  // Módulo Web (11 dic 2026): tokens de GitHub y Cloudflare y la clave del conector de WordPress, sellados igual.
  { table: 'web_credentials', col: 'secret' },
  { table: 'web_sites', col: 'connector_secret' }
];

// Claves de ops_settings cuyo valor es un JSON `{ encrypted, iv }` (Resend, administración de Anthropic, DigitalOcean).
const SETTING_KEYS = ['email_resend_key', 'email_webhook_secret', 'anthropic_admin_key', 'do_api_token'];

function loadKey(name) {
  const hex = process.env[name];
  if (!hex || !/^[0-9a-f]{64}$/i.test(hex)) {
    console.error(`${name} debe ser una clave de 64 caracteres hexadecimales.`);
    process.exit(1);
  }
  return Buffer.from(hex, 'hex');
}

function decrypt(key, encrypted, iv) {
  const buf = Buffer.from(encrypted, 'hex');
  const decipher = crypto.createDecipheriv(ALGORITHM, key, Buffer.from(iv, 'hex'));
  decipher.setAuthTag(buf.subarray(buf.length - 16));
  return Buffer.concat([decipher.update(buf.subarray(0, buf.length - 16)), decipher.final()]).toString('utf8');
}

function encrypt(key, text) {
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const ct = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return { encrypted: Buffer.concat([ct, cipher.getAuthTag()]).toString('hex'), iv: iv.toString('hex') };
}

async function main() {
  const apply = process.argv.includes('--apply');
  const oldKey = loadKey('OLD_AI_ENCRYPTION_KEY');
  const newKey = loadKey('NEW_AI_ENCRYPTION_KEY');
  if (oldKey.equals(newKey)) {
    console.error('La clave nueva es igual a la vieja: no hay nada que rotar.');
    process.exit(1);
  }
  if (!process.env.POSTGRES_URL) {
    console.error('Falta POSTGRES_URL.');
    process.exit(1);
  }

  const sql = postgres(process.env.POSTGRES_URL, { max: 1 });
  let total = 0;
  try {
    // Descifra con la vieja, cifra con la nueva y comprueba la ida y vuelta. `where` describe el valor en los errores.
    const rotate = (encHex, ivHex, where) => {
      let plain;
      try {
        plain = decrypt(oldKey, encHex, ivHex);
      } catch {
        throw new Error(`No se pudo descifrar ${where} con la clave vieja. No se ha cambiado nada.`);
      }
      const next = encrypt(newKey, plain);
      if (decrypt(newKey, next.encrypted, next.iv) !== plain) throw new Error(`La comprobación de ida y vuelta falló en ${where}.`);
      return next;
    };
    const parseSealed = (text, where) => {
      try {
        const v = JSON.parse(text);
        if (v && typeof v.encrypted === 'string' && typeof v.iv === 'string') return v;
      } catch {
        /* abajo */
      }
      throw new Error(`${where} no tiene el formato { encrypted, iv }. No se ha cambiado nada.`);
    };

    await sql.begin(async (tx) => {
      // Los nombres de tabla y columna vienen de las listas de arriba, no de entrada externa.
      for (const { table, enc, iv, pk = 'id' } of TARGETS) {
        const rows = await tx.unsafe(`SELECT ${pk} AS pk, ${enc} AS enc, ${iv} AS iv FROM ${table} WHERE ${enc} IS NOT NULL FOR UPDATE`);
        for (const row of rows) {
          const next = rotate(row.enc, row.iv, `${table}.${enc} (${pk} ${row.pk})`);
          if (apply) await tx.unsafe(`UPDATE ${table} SET ${enc} = $1, ${iv} = $2 WHERE ${pk} = $3`, [next.encrypted, next.iv, row.pk]);
          total++;
        }
        console.log(`${table}.${enc}: ${rows.length} valor(es)`);
      }
      for (const { table, col } of JSON_TARGETS) {
        const rows = await tx.unsafe(`SELECT id AS pk, ${col} AS val FROM ${table} WHERE ${col} IS NOT NULL FOR UPDATE`);
        for (const row of rows) {
          const where = `${table}.${col} (id ${row.pk})`;
          const sealed = parseSealed(row.val, where);
          const next = rotate(sealed.encrypted, sealed.iv, where);
          if (apply) await tx.unsafe(`UPDATE ${table} SET ${col} = $1 WHERE id = $2`, [JSON.stringify(next), row.pk]);
          total++;
        }
        console.log(`${table}.${col}: ${rows.length} valor(es)`);
      }
      const settings = await tx.unsafe(`SELECT id AS pk, key, value FROM ops_settings WHERE key = ANY($1) FOR UPDATE`, [SETTING_KEYS]);
      for (const row of settings) {
        const where = `ops_settings «${row.key}» (id ${row.pk})`;
        const sealed = parseSealed(row.value, where);
        const next = rotate(sealed.encrypted, sealed.iv, where);
        if (apply) await tx.unsafe(`UPDATE ops_settings SET value = $1 WHERE id = $2`, [JSON.stringify(next), row.pk]);
        total++;
      }
      console.log(`ops_settings (${SETTING_KEYS.join(', ')}): ${settings.length} valor(es)`);
    });
    console.log(
      apply
        ? `\nListo: ${total} valor(es) recifrados con la clave nueva.\nAhora pon NEW_AI_ENCRYPTION_KEY como AI_ENCRYPTION_KEY en .env y reinicia la app (docker compose up -d).`
        : `\nPrueba en seco OK: ${total} valor(es) se pueden rotar. No se ha escrito nada; repite con --apply.`
    );
  } catch (e) {
    console.error(`\nERROR: ${e instanceof Error ? e.message : e}`);
    process.exitCode = 1;
  } finally {
    await sql.end();
  }
}

main();
