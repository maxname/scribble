import { describe, expect, it } from "vitest";
import { type DataModelSource, dataModel } from "./data-model";
import { looksLikeDdl, parseDdl, sqlName, toDdl } from "./ddl";

// A pg_dump schema with a little data: schema-qualified names, keys added by
// ALTER TABLE, a function body and a COPY block full of «;» and quotes.
const PG_DUMP = String.raw`--
-- PostgreSQL database dump
--

\restrict 7fGx2k

SET statement_timeout = 0;
SET client_encoding = 'UTF8';
SELECT pg_catalog.set_config('search_path', '', false);

CREATE SCHEMA sales;

CREATE TYPE public.order_status AS ENUM (
    'new',
    'paid'
);

CREATE FUNCTION public.touch() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  NEW.updated_at := now(); -- a «;» inside
  RETURN NEW;
END;
$$;

--
-- Name: customers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.customers (
    id bigint NOT NULL,
    email character varying(255) NOT NULL,
    name text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE public.customers OWNER TO postgres;

CREATE SEQUENCE public.customers_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE public.customers_id_seq OWNED BY public.customers.id;

CREATE TABLE sales.orders (
    id bigint NOT NULL,
    customer_id bigint NOT NULL,
    status public.order_status DEFAULT 'new'::public.order_status NOT NULL,
    total numeric(14,2) DEFAULT 0.00,
    tags text[],
    note text,
    CONSTRAINT orders_total_check CHECK ((total >= (0)::numeric))
);

CREATE TABLE sales.order_items (
    order_id bigint NOT NULL,
    line integer NOT NULL,
    product_id bigint,
    qty integer DEFAULT 1 NOT NULL
);

COMMENT ON TABLE sales.orders IS 'Заказы; с «;» внутри';

COPY public.customers (id, email, name, created_at) FROM stdin;
1	ann@example.com	Ann	2024-01-01 00:00:00+00
2	o'brien@example.com	O'Brien; Jr	\N
\.

ALTER TABLE ONLY public.customers ALTER COLUMN id SET DEFAULT nextval('public.customers_id_seq'::regclass);

ALTER TABLE ONLY public.customers
    ADD CONSTRAINT customers_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.customers
    ADD CONSTRAINT customers_email_key UNIQUE (email);

ALTER TABLE ONLY sales.orders
    ADD CONSTRAINT orders_pkey PRIMARY KEY (id);

ALTER TABLE ONLY sales.order_items
    ADD CONSTRAINT order_items_pkey PRIMARY KEY (order_id, line);

CREATE INDEX orders_customer_idx ON sales.orders USING btree (customer_id);

ALTER TABLE ONLY sales.orders
    ADD CONSTRAINT orders_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.customers(id) ON DELETE CASCADE;

ALTER TABLE ONLY sales.order_items
    ADD CONSTRAINT order_items_order_id_fkey FOREIGN KEY (order_id) REFERENCES sales.orders(id) DEFERRABLE INITIALLY DEFERRED;

\unrestrict 7fGx2k
`;

describe("parseDdl", () => {
  it("reads a pg_dump schema", () => {
    const { model, errors, skipped } = parseDdl(PG_DUMP);
    expect(errors).toEqual([]);
    expect(model.tables).toEqual([
      {
        name: "customers",
        schema: "public",
        columns: [
          { name: "id", type: "bigint", pk: true },
          { name: "email", type: "character varying(255)", nullable: false, unique: true },
          { name: "name", type: "text" },
          { name: "created_at", type: "timestamp with time zone", nullable: false },
        ],
      },
      {
        name: "orders",
        schema: "sales",
        columns: [
          { name: "id", type: "bigint", pk: true },
          {
            name: "customer_id",
            type: "bigint",
            nullable: false,
            fk: { table: "customers", schema: "public", column: "id" },
          },
          { name: "status", type: "public.order_status", nullable: false },
          { name: "total", type: "numeric(14,2)" },
          { name: "tags", type: "text[]" },
          { name: "note", type: "text" },
        ],
      },
      {
        name: "order_items",
        schema: "sales",
        columns: [
          {
            name: "order_id",
            type: "bigint",
            pk: true,
            fk: { table: "orders", schema: "sales", column: "id" },
          },
          { name: "line", type: "integer", pk: true },
          { name: "product_id", type: "bigint" },
          { name: "qty", type: "integer", nullable: false },
        ],
      },
    ]);
    expect(model.relations).toEqual([
      {
        from: { table: "orders", schema: "sales", column: "customer_id" },
        to: { table: "customers", schema: "public", column: "id" },
        cardinality: "n:1",
      },
      {
        from: { table: "order_items", schema: "sales", column: "order_id" },
        to: { table: "orders", schema: "sales", column: "id" },
        cardinality: "n:1",
      },
    ]);
    expect(skipped.map((s) => s.what)).toEqual([
      "SET",
      "SET",
      "SELECT",
      "CREATE SCHEMA",
      "CREATE TYPE",
      "CREATE FUNCTION",
      "ALTER TABLE customers OWNER TO",
      "CREATE SEQUENCE",
      "ALTER SEQUENCE",
      "CHECK orders",
      "COMMENT ON TABLE",
      "COPY",
      "ALTER TABLE customers ALTER COLUMN",
      "CREATE INDEX",
    ]);
    expect(skipped.find((s) => s.what === "COPY")?.line).toBe(68);
    expect(skipped.at(-1)?.line).toBe(87);
  });

  it("reads inline keys, quoted names and comments, and a trailing comma", () => {
    const { model, errors } = parseDdl(`
CREATE TABLE IF NOT EXISTS "User" (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "Email" text NOT NULL UNIQUE, -- the login
  manager_id uuid REFERENCES "User" (id) ON DELETE SET NULL,
  score double precision CHECK (score >= 0),
  /* precise to the millisecond */
  seen timestamp(3) without time zone,
  grid integer[][],
);
create table profiles (
  user_id uuid primary key references "User",
  bio varchar(500) default '' not null
);`);
    expect(errors).toEqual([]);
    expect(model.tables).toEqual([
      {
        name: "User",
        columns: [
          { name: "id", type: "uuid", pk: true },
          { name: "Email", type: "text", nullable: false, unique: true },
          { name: "manager_id", type: "uuid", fk: { table: "User", column: "id" } },
          { name: "score", type: "double precision" },
          { name: "seen", type: "timestamp(3) without time zone" },
          { name: "grid", type: "integer[][]" },
        ],
      },
      {
        name: "profiles",
        columns: [
          { name: "user_id", type: "uuid", pk: true, fk: { table: "User", column: "id" } },
          { name: "bio", type: "varchar(500)", nullable: false },
        ],
      },
    ]);
    // A key that is the whole primary key is one-to-one; a self reference.
    expect(model.relations.map((r) => [r.from.table, r.to.table, r.cardinality])).toEqual([
      ["User", "User", "n:1"],
      ["profiles", "User", "1:1"],
    ]);
  });

  it("reads composite keys and unique keys as table constraints", () => {
    const { model, errors, skipped } = parseDdl(`
CREATE TABLE shipments (
  order_id bigint,
  line int,
  carrier text,
  tracking text,
  PRIMARY KEY (order_id, line),
  CONSTRAINT one_tracking UNIQUE (carrier, tracking),
  UNIQUE (tracking)
);
CREATE TABLE events (
  id bigserial PRIMARY KEY,
  order_id bigint NOT NULL,
  line int NOT NULL,
  FOREIGN KEY (order_id, line) REFERENCES shipments (order_id, line)
);`);
    expect(errors).toEqual([]);
    expect(model.tables[0]?.columns.filter((c) => c.pk).map((c) => c.name)).toEqual([
      "order_id",
      "line",
    ]);
    expect(model.tables[0]?.columns.find((c) => c.name === "tracking")?.unique).toBe(true);
    expect(skipped).toContainEqual({ line: 8, what: "UNIQUE (carrier, tracking)" });
    expect(model.tables[1]?.columns.map((c) => c.fk?.column)).toEqual([
      undefined,
      "order_id",
      "line",
    ]);
    expect(model.relations).toHaveLength(2);
  });

  it("reads keys to tables declared later and to tables outside the script", () => {
    const { model, errors, skipped } = parseDdl(`
CREATE TABLE orders (
  id int PRIMARY KEY,
  customer_id int REFERENCES customers,
  warehouse_id int REFERENCES stock.warehouses (id),
  region_id int REFERENCES regions
);
CREATE TABLE customers (id int PRIMARY KEY);`);
    expect(errors).toEqual([]);
    expect(model.tables[0]?.columns.map((c) => c.fk)).toEqual([
      undefined,
      { table: "customers", column: "id" },
      { table: "warehouses", schema: "stock", column: "id" },
      undefined,
    ]);
    expect(skipped).toEqual([{ line: 6, what: "REFERENCES regions: колонка не указана" }]);
  });

  it("is tolerant of MySQL, SQLite and MS SQL", () => {
    const mysql = parseDdl(`/*!40101 SET NAMES utf8mb4 */;
DROP TABLE IF EXISTS \`orders\`;
CREATE TABLE \`orders\` (
  \`id\` int(11) unsigned NOT NULL AUTO_INCREMENT,
  \`key\` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL COMMENT 'внешний ключ',
  \`user_id\` int(11) DEFAULT NULL,
  \`updated\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`),
  UNIQUE KEY \`uk_key\` (\`key\`),
  KEY \`idx_user\` (\`user_id\`),
  CONSTRAINT \`fk_user\` FOREIGN KEY (\`user_id\`) REFERENCES \`users\` (\`id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`);
    expect(mysql.errors).toEqual([]);
    expect(mysql.model.tables[0]?.columns).toEqual([
      { name: "id", type: "int(11) unsigned", pk: true },
      { name: "key", type: "varchar(64)", nullable: false, unique: true },
      { name: "user_id", type: "int(11)", fk: { table: "users", column: "id" } },
      { name: "updated", type: "timestamp", nullable: false },
    ]);
    expect(mysql.skipped.map((s) => s.what)).toEqual(["DROP TABLE", "KEY orders"]);

    const sqlServer = parseDdl(`CREATE TABLE [dbo].[Orders] (
  [Id] [int] IDENTITY(1,1) NOT NULL,
  [Total] [decimal](18, 2) NULL,
  CONSTRAINT [PK_Orders] PRIMARY KEY CLUSTERED ([Id] ASC)
)
GO
CREATE TABLE [dbo].[Lines] ([OrderId] [int] NOT NULL REFERENCES [dbo].[Orders] ([Id]))
GO`);
    expect(sqlServer.errors).toEqual([]);
    expect(sqlServer.model.tables).toEqual([
      {
        name: "Orders",
        schema: "dbo",
        columns: [
          { name: "Id", type: "int", pk: true },
          { name: "Total", type: "decimal(18,2)" },
        ],
      },
      {
        name: "Lines",
        schema: "dbo",
        columns: [
          {
            name: "OrderId",
            type: "int",
            nullable: false,
            fk: { table: "Orders", schema: "dbo", column: "Id" },
          },
        ],
      },
    ]);

    // Statements without «;» between them.
    const loose = parseDdl("CREATE TABLE a (id int)\nCREATE TABLE b (id int)");
    expect(loose.model.tables.map((t) => t.name)).toEqual(["a", "b"]);
  });

  it("reads identity columns, partitions and keys added later", () => {
    const { model, errors, skipped } = parseDdl(`
CREATE UNLOGGED TABLE public.measurements (
    id bigint GENERATED ALWAYS AS IDENTITY (START WITH 1 INCREMENT BY 1),
    key text CONSTRAINT key_required NOT NULL,
    note text DEFAULT E'it\\'s; fine',
    total numeric GENERATED ALWAYS AS (id * 2) STORED,
    sensor_id integer
) PARTITION BY RANGE (id);
CREATE TABLE public.measurements_2024 PARTITION OF public.measurements FOR VALUES FROM (1) TO (100);
CREATE TABLE public.copy (LIKE public.measurements INCLUDING ALL);
CREATE TABLE public.sensors (id integer NOT NULL);
ALTER TABLE public.sensors ADD CONSTRAINT sensors_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.measurements
    ADD CONSTRAINT measurements_sensor_fkey FOREIGN KEY (sensor_id) REFERENCES public.sensors(id) NOT VALID,
    ADD COLUMN IF NOT EXISTS unit varchar(8) NOT NULL;`);
    expect(errors).toEqual([]);
    expect(model.tables.map((t) => t.name)).toEqual(["measurements", "copy", "sensors"]);
    expect(model.tables[0]?.columns).toEqual([
      { name: "id", type: "bigint" },
      { name: "key", type: "text", nullable: false },
      { name: "note", type: "text" },
      { name: "total", type: "numeric" },
      {
        name: "sensor_id",
        type: "integer",
        fk: { table: "sensors", schema: "public", column: "id" },
      },
      { name: "unit", type: "varchar(8)", nullable: false },
    ]);
    expect(skipped.map((s) => s.what)).toEqual([
      "CREATE TABLE measurements_2024 PARTITION",
      "LIKE в copy",
    ]);
  });

  it("reports errors by line, in Russian, with a hint", () => {
    const unclosed = parseDdl(
      "CREATE TABLE t (\n  id int,\n  name text;\nCREATE TABLE u (id int);",
    );
    expect(unclosed.errors).toEqual([
      {
        line: 1,
        message: "Строка 1: не закрыта скобка в CREATE TABLE «t»",
        hint: "Список колонок кончается «)» перед «;».",
      },
    ]);
    expect(unclosed.model.tables.map((t) => t.name)).toEqual(["u"]);

    const noType = parseDdl("CREATE TABLE t (\n  id int,\n  name NOT NULL\n);");
    expect(noType.errors).toEqual([
      {
        line: 3,
        message: "Строка 3: у колонки «name» нет типа",
        hint: "Пишите «имя тип», например «id bigint».",
      },
    ]);

    const badKey = parseDdl(
      "CREATE TABLE a (id int PRIMARY KEY);\n\nCREATE TABLE b (\n  a_id int REFERENCES a (uid)\n);",
    );
    expect(badKey.errors.map((e) => e.message)).toEqual([
      "Строка 4: в таблице «a» нет колонки «uid»",
    ]);

    const counts = parseDdl(
      "CREATE TABLE a (x int, y int, PRIMARY KEY (x, y));\nCREATE TABLE b (x int, y int,\n FOREIGN KEY (x, y) REFERENCES a (x));",
    );
    expect(counts.errors.map((e) => e.message)).toEqual([
      "Строка 3: в FOREIGN KEY 2 колонки, а в REFERENCES — 1",
    ]);

    expect(
      parseDdl("ALTER TABLE ONLY ghosts\n  ADD CONSTRAINT p PRIMARY KEY (id);").errors,
    ).toEqual([
      {
        line: 2,
        message: "Строка 2: таблица «ghosts» не объявлена",
        hint: "ALTER TABLE должен идти после CREATE TABLE этой таблицы.",
      },
    ]);
    expect(
      parseDdl("CREATE TABLE a (id int);\nCREATE TABLE a (id int);").errors.map((e) => e.message),
    ).toEqual(["Строка 2: таблица «a» уже объявлена"]);
    expect(
      parseDdl("CREATE TABLE a (\n id int,\n id text\n);").errors.map((e) => e.message),
    ).toEqual(["Строка 3: колонка «id» уже есть в таблице «a»"]);
    expect(
      parseDdl("CREATE TABLE a (id int,\n note text DEFAULT 'oops\n);").errors[0],
    ).toMatchObject({
      line: 2,
      message: "Строка 2: не закрыта строка",
    });
    expect(parseDdl("/* a\n b").errors[0]).toMatchObject({
      line: 1,
      message: "Строка 1: не закрыт комментарий",
    });
    expect(parseDdl('CREATE TABLE "a (id int);').errors[0]?.message).toBe(
      "Строка 1: не закрыто имя в кавычках",
    );
    expect(parseDdl("SELECT 1;").errors).toEqual([
      {
        line: 1,
        message: "В тексте нет CREATE TABLE",
        hint: "Вставьте определения таблиц: CREATE TABLE имя (колонка тип, …);",
      },
    ]);
  });
});

describe("toDdl", () => {
  it("writes readable PostgreSQL", () => {
    const model = dataModel([
      {
        name: "customers",
        columns: [
          { name: "id", type: "bigint", pk: true },
          { name: "email", type: "text", nullable: false, unique: true },
        ],
      },
      {
        name: "order",
        schema: "Sales",
        columns: [
          { name: "id", type: "bigint", pk: true },
          {
            name: "customer_id",
            type: "bigint",
            nullable: false,
            fk: { table: "customers", column: "id" },
          },
          { name: "total", type: "numeric(14,2)" },
        ],
      },
    ]);
    expect(toDdl(model)).toBe(`CREATE TABLE customers (
    id bigint PRIMARY KEY,
    email text NOT NULL UNIQUE
);

CREATE TABLE "Sales"."order" (
    id bigint PRIMARY KEY,
    customer_id bigint NOT NULL,
    total numeric(14,2),
    FOREIGN KEY (customer_id) REFERENCES customers (id)
);
`);
  });

  it("puts keys to later tables at the end and notes relations without keys", () => {
    const model: DataModelSource = dataModel(
      [
        {
          name: "a",
          columns: [
            { name: "id", type: "int", pk: true },
            { name: "b_id", type: "int", fk: { table: "b", column: "id" } },
          ],
        },
        { name: "b", columns: [{ name: "id", type: "int", pk: true }] },
      ],
      [{ from: { table: "a" }, to: { table: "b" }, cardinality: "n:n", label: "links" }],
    );
    const ddl = toDdl(model);
    expect(ddl).toContain("ALTER TABLE a ADD FOREIGN KEY (b_id) REFERENCES b (id);");
    expect(ddl).toContain("-- Связь без внешнего ключа: a n:n b «links»");
    expect(ddl.indexOf("ALTER TABLE")).toBeGreaterThan(ddl.indexOf("CREATE TABLE b"));
  });

  it("quotes names PostgreSQL would fold or refuse", () => {
    expect(sqlName("orders")).toBe("orders");
    expect(sqlName("Orders")).toBe('"Orders"');
    expect(sqlName("user")).toBe('"user"');
    expect(sqlName("key")).toBe('"key"');
    expect(sqlName('a"b c')).toBe('"a""b c"');
  });

  it("reads back what it writes", () => {
    const sources = [
      PG_DUMP,
      `CREATE TABLE "User" (id uuid PRIMARY KEY, "Email" text NOT NULL UNIQUE,
         manager_id uuid REFERENCES "User" (id));
       CREATE TABLE profiles (user_id uuid PRIMARY KEY REFERENCES "User");`,
      `CREATE TABLE a (x int, y int, PRIMARY KEY (x, y), z text UNIQUE);
       CREATE TABLE b (id int PRIMARY KEY, x int NOT NULL, y int NOT NULL,
         FOREIGN KEY (x, y) REFERENCES a (x, y), c_id int REFERENCES c (id));
       CREATE TABLE c (id int PRIMARY KEY, "order" text, "key" varchar(10));`,
    ];
    for (const source of sources) {
      const first = parseDdl(source);
      expect(first.errors).toEqual([]);
      const again = parseDdl(toDdl(first.model));
      expect(again.errors).toEqual([]);
      expect(again.model).toEqual(first.model);
    }
  });
});

describe("looksLikeDdl", () => {
  it("knows a DDL script from other text", () => {
    expect(looksLikeDdl(PG_DUMP)).toBe(true);
    expect(looksLikeDdl("create table t (id int);")).toBe(true);
    expect(looksLikeDdl('-- users\nCREATE TABLE IF NOT EXISTS "My Users" (id int);')).toBe(true);
    expect(looksLikeDdl("CREATE TABLE [dbo].[Orders] ([Id] int)")).toBe(true);
    expect(looksLikeDdl("SELECT * FROM orders;")).toBe(false);
    expect(looksLikeDdl("Let's create table (later)")).toBe(false);
    expect(looksLikeDdl("erDiagram\n  CUSTOMER ||--o{ ORDER : places")).toBe(false);
    expect(looksLikeDdl("CREATE TABLE t AS SELECT 1;")).toBe(false);
  });
});
