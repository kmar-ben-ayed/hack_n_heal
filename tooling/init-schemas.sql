-- One schema per owner. Zone tables may reference core.* only, never another zone.
CREATE SCHEMA IF NOT EXISTS core;
CREATE SCHEMA IF NOT EXISTS zone_a;
CREATE SCHEMA IF NOT EXISTS zone_b;
CREATE SCHEMA IF NOT EXISTS zone_c;
