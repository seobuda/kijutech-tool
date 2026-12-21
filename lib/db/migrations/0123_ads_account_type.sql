ALTER TABLE ads_accounts ADD COLUMN account_type varchar(10),
 ADD CONSTRAINT ads_accounts_account_type_check CHECK (account_type IS NULL OR account_type IN ('contactos','tienda'));
