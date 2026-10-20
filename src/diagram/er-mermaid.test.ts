import { describe, expect, it } from "vitest";
import { type DataModelSource, type DataTable, dataModel } from "./data-model";
import { parseDdl } from "./ddl";
import {
  looksLikeMermaidEr,
  mermaidType,
  parseMermaidEr,
  sqlType,
  toMermaidEr,
} from "./er-mermaid";

describe("parseMermaidEr", () => {
  it("reads relationships between entities without attributes (Mermaid's first example)", () => {
    const { model, errors } = parseMermaidEr(`erDiagram
    CUSTOMER ||--o{ ORDER : places
    ORDER ||--|{ LINE-ITEM : contains
    CUSTOMER }|..|{ DELIVERY-ADDRESS : uses`);
    expect(errors).toEqual([]);
    expect(model.tables).toEqual([
      { name: "CUSTOMER", columns: [] },
      { name: "ORDER", columns: [] },
      { name: "LINE-ITEM", columns: [] },
      { name: "DELIVERY-ADDRESS", columns: [] },
    ]);
    expect(model.relations).toEqual([
      { from: { table: "ORDER" }, to: { table: "CUSTOMER" }, cardinality: "n:1", label: "places" },
      {
        from: { table: "LINE-ITEM" },
        to: { table: "ORDER" },
        cardinality: "n:1",
        label: "contains",
      },
      {
        from: { table: "CUSTOMER" },
        to: { table: "DELIVERY-ADDRESS" },
        cardinality: "n:n",
        label: "uses",
      },
    ]);
  });

  it("reads attributes and ties FK attributes to their relationships (Mermaid's attributes example)", () => {
    const { model, errors, skipped } = parseMermaidEr(`---
title: Drivers
---
erDiagram
    %% Who may drive which car
    CAR ||--o{ NAMED-DRIVER : allows
    CAR {
        string registrationNumber PK
        string make
        string model
        string[] parts
    }
    PERSON ||--o{ NAMED-DRIVER : is
    PERSON {
        string driversLicense PK "The license #"
        string(99) firstName "Only 99 characters are allowed"
        string lastName
        string phone UK
        int age
    }
    NAMED-DRIVER {
        string carRegistrationNumber PK, FK
        string driverLicence PK, FK
    }
    MANUFACTURER only one to zero or more CAR : makes`);
    expect(errors).toEqual([]);
    expect(skipped).toEqual([]);
    expect(model.tables.map((t) => t.name)).toEqual([
      "CAR",
      "NAMED-DRIVER",
      "PERSON",
      "MANUFACTURER",
    ]);
    const person = model.tables[2] as DataTable;
    expect(person.columns).toEqual([
      { name: "driversLicense", type: "string", pk: true },
      { name: "firstName", type: "string(99)" },
      { name: "lastName", type: "string" },
      { name: "phone", type: "string", unique: true },
      { name: "age", type: "int" },
    ]);
    expect(model.tables[1]?.columns).toEqual([
      {
        name: "carRegistrationNumber",
        type: "string",
        pk: true,
        fk: { table: "CAR", column: "registrationNumber" },
      },
      {
        name: "driverLicence",
        type: "string",
        pk: true,
        fk: { table: "PERSON", column: "driversLicense" },
      },
    ]);
    expect(model.relations).toEqual([
      {
        from: { table: "NAMED-DRIVER", column: "carRegistrationNumber" },
        to: { table: "CAR", column: "registrationNumber" },
        cardinality: "n:1",
        label: "allows",
      },
      {
        from: { table: "NAMED-DRIVER", column: "driverLicence" },
        to: { table: "PERSON", column: "driversLicense" },
        cardinality: "n:1",
        label: "is",
      },
      { from: { table: "CAR" }, to: { table: "MANUFACTURER" }, cardinality: "n:1", label: "makes" },
    ]);
  });

  it("finds a key by its name and reads the markers' meaning into it", () => {
    const { model, errors } = parseMermaidEr(`erDiagram
  customers ||--o{ orders : "places"
  users ||--o| profiles : has
  customers {
    bigint id PK
  }
  orders {
    bigint id PK
    bigint customer_id FK
  }
  users {
    int id PK
  }
  profiles {
    int user_id FK
  }`);
    expect(errors).toEqual([]);
    const orders = model.tables.find((t) => t.name === "orders");
    // «||» on the customers' side: every order has one — NOT NULL.
    expect(orders?.columns[1]).toEqual({
      name: "customer_id",
      type: "bigint",
      fk: { table: "customers", column: "id" },
      nullable: false,
    });
    // One-to-one: the key is unique.
    expect(model.tables.find((t) => t.name === "profiles")?.columns[0]).toMatchObject({
      unique: true,
      fk: { table: "users", column: "id" },
    });
    expect(model.relations.map((r) => [r.from.table, r.to.table, r.cardinality, r.label])).toEqual([
      ["orders", "customers", "n:1", "places"],
      ["profiles", "users", "1:1", "has"],
    ]);
  });

  it("reads aliases, quoted names and one-line blocks", () => {
    const { model, errors } = parseMermaidEr(`erDiagram
    p[Person] {
        string firstName
    }
    a["Customer Account"] { string email UK }
    "sales.orders" { int id PK }
    p ||--o| a : has`);
    expect(errors).toEqual([]);
    expect(model.tables).toEqual([
      { name: "Person", columns: [{ name: "firstName", type: "string" }] },
      { name: "Customer Account", columns: [{ name: "email", type: "string", unique: true }] },
      { name: "orders", schema: "sales", columns: [{ name: "id", type: "int", pk: true }] },
    ]);
    expect(model.relations).toEqual([
      {
        from: { table: "Person" },
        to: { table: "Customer Account" },
        cardinality: "1:1",
        label: "has",
      },
    ]);
  });

  it("lists FK attributes it can't tie to anything and the lines it reads past", () => {
    const { model, skipped } = parseMermaidEr(`erDiagram
    direction LR
    A {
      int id PK
      int ghost_id FK
    }
    style A fill:#f9f`);
    expect(model.tables[0]?.columns[1]).toEqual({ name: "ghost_id", type: "int" });
    expect(skipped).toEqual([
      { line: 2, what: "direction" },
      { line: 5, what: "FK A.ghost_id: не найдено, на что ссылается" },
      { line: 7, what: "style" },
    ]);
  });

  it("reports errors by line, in Russian, with a hint", () => {
    expect(parseMermaidEr("flowchart LR\n  a --> b").errors).toEqual([
      {
        line: 1,
        message: "Нужна диаграмма erDiagram",
        hint: "Начните с «erDiagram»; другие виды диаграмм здесь не читаются.",
      },
    ]);
    expect(parseMermaidEr("erDiagram\n  A {\n    int id\n").errors).toEqual([
      {
        line: 2,
        message: "Строка 2: не закрыт блок «A»",
        hint: "Добавьте «}» после его колонок.",
      },
    ]);
    const relation = parseMermaidEr("erDiagram\n  A ||--o{ B : ok\n  A ||--x{ B : bad").errors;
    expect(relation).toHaveLength(1);
    expect(relation[0]).toMatchObject({
      line: 3,
      message: "Строка 3: не понял связь «A ||--x{ B : bad»",
    });
    expect(relation[0]?.hint).toContain("CUSTOMER ||--o{ ORDER : places");
    expect(parseMermaidEr("erDiagram\n  A {\n    int\n  }").errors[0]).toMatchObject({
      line: 3,
      message: "Строка 3: не понял колонку «int»",
    });
    expect(parseMermaidEr("erDiagram\n  A\n  }").errors[0]?.message).toBe("Строка 3: лишняя «}»");
    expect(parseMermaidEr("erDiagram\n  just some words").errors[0]?.message).toBe(
      "Строка 2: не понял строку «just some words»",
    );
    expect(parseMermaidEr("erDiagram\n  A {\n  int id\n  int id\n  }").errors[0]?.message).toBe(
      "Строка 4: колонка «id» уже есть в «A»",
    );
  });
});

describe("types", () => {
  it("writes SQL types as one Mermaid word and reads them back", () => {
    for (const type of [
      "bigint",
      "numeric(14,2)",
      "character varying(255)",
      "timestamp with time zone",
      "timestamp(3) without time zone",
      "double precision",
      "text[]",
      "int unsigned",
      "order_status",
    ]) {
      const word = mermaidType(type);
      expect(word, type).toMatch(/^[\w()[\]-]+$/);
      expect(sqlType(word)).toBe(type);
    }
    expect(mermaidType("numeric(14, 2)")).toBe("numeric(14-2)");
    expect(mermaidType("")).toBe("text");
  });
});

const ROUND_TRIP: DataModelSource = dataModel(
  [
    {
      name: "customers",
      schema: "sales",
      columns: [
        { name: "id", type: "bigint", pk: true },
        { name: "email", type: "character varying(255)", unique: true },
        { name: "joined", type: "timestamp with time zone" },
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
          fk: { table: "customers", schema: "sales", column: "id" },
        },
        {
          name: "referrer_id",
          type: "bigint",
          fk: { table: "customers", schema: "sales", column: "id" },
        },
        { name: "total", type: "numeric(14,2)" },
      ],
    },
    {
      name: "Order Notes",
      columns: [
        {
          name: "order_id",
          type: "bigint",
          pk: true,
          fk: { table: "orders", schema: "sales", column: "id" },
        },
        { name: "text", type: "text" },
      ],
    },
    { name: "tags", columns: [] },
  ],
  [
    {
      from: { table: "orders", schema: "sales" },
      to: { table: "tags" },
      cardinality: "n:n",
      label: "tagged with",
    },
    { from: { table: "tags" }, to: { table: "Order Notes" }, cardinality: "1:1" },
    {
      from: { table: "tags" },
      to: { table: "customers", schema: "sales" },
      cardinality: "n:1",
      label: "owned",
    },
  ],
);

describe("toMermaidEr", () => {
  it("writes a readable erDiagram", () => {
    const model = dataModel([
      {
        name: "customers",
        columns: [
          { name: "id", type: "bigint", pk: true },
          { name: "email", type: "text", unique: true },
        ],
      },
      {
        name: "orders",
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
    expect(toMermaidEr(model)).toBe(`erDiagram
    customers {
        bigint id PK
        text email UK
    }
    orders {
        bigint id PK
        bigint customer_id FK "references customers.id"
        numeric(14-2) total
    }
    customers ||--o{ orders : customer_id
`);
  });

  it("reads back what it writes", () => {
    const text = toMermaidEr(ROUND_TRIP);
    const again = parseMermaidEr(text);
    expect(again.errors).toEqual([]);
    expect(again.skipped).toEqual([]);
    expect(again.model).toEqual(ROUND_TRIP);
  });

  it("carries a DDL schema over, but for NOT NULL off the keys", () => {
    const ddl = parseDdl(`CREATE TABLE public.customers (id bigint PRIMARY KEY, name text NOT NULL);
CREATE TABLE public.orders (
  id bigint PRIMARY KEY,
  customer_id bigint NOT NULL REFERENCES public.customers (id),
  total numeric(14,2) NOT NULL
);`).model;
    const again = parseMermaidEr(toMermaidEr(ddl)).model;
    const expected = structuredClone(ddl);
    delete expected.tables[0]?.columns[1]?.nullable;
    delete expected.tables[1]?.columns[2]?.nullable;
    expect(again).toEqual(expected);
  });

  it("keeps a key to a table outside the model in its comment alone", () => {
    const model = dataModel([
      {
        name: "orders",
        columns: [{ name: "region_id", type: "int", fk: { table: "regions", column: "id" } }],
      },
    ]);
    const text = toMermaidEr(model);
    expect(text).not.toContain("||--");
    expect(parseMermaidEr(text).model).toEqual(model);
  });
});

describe("looksLikeMermaidEr", () => {
  it("knows an erDiagram from other text", () => {
    expect(looksLikeMermaidEr("erDiagram\n  A ||--o{ B : x")).toBe(true);
    expect(looksLikeMermaidEr("%% models\n\n  erDiagram")).toBe(true);
    expect(looksLikeMermaidEr("---\ntitle: Shop\n---\nerDiagram\n")).toBe(true);
    expect(looksLikeMermaidEr("flowchart LR\n  a --> b")).toBe(false);
    expect(looksLikeMermaidEr("CREATE TABLE t (id int);")).toBe(false);
    expect(looksLikeMermaidEr("an erDiagram")).toBe(false);
  });
});
