-- An owner may correct the country and currency. The server checks who is asking.
-- Before the first record with an amount is added, this must be locked for businesses that have one.
GRANT UPDATE ("countryCode", "currency") ON "organization" TO ai4smes_login;
