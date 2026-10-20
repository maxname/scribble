// The block catalog (pure) for the «+ Вставить» palette and the smart block:
// the library's forms as generic blocks («Сервис», «База данных»…), then
// common technologies (PostgreSQL, Kafka, Nginx…), each with a form, an
// Iconify icon, a built-in style preset and a kind word for the results.
// Found by name, alias (Russian, English, transliterations, short forms),
// word, first letters («бд» → «База данных») or a part of the name, «ё» as
// «е», and typed in the wrong keyboard layout too («зщыепкуы» → postgres).
import type { ShapeKind } from "./shapes";

export interface CatalogBlock {
  id: string;
  // What the user sees: «PostgreSQL», «Kafka», «Сервис».
  name: string;
  // Other names it is found by: Russian and English, transliterations,
  // short forms («постгрес», «pg»). Lower case.
  aliases: string[];
  // The palette's section.
  group: string;
  // The library form it is drawn with.
  kind: ShapeKind;
  // An Iconify id («logos:postgresql»); absent: the form alone.
  icon?: string;
  // A built-in style preset id (`BUILT_IN_PRESETS`); absent: the user's
  // default style.
  preset?: string;
  // The kind word shown in results («база данных»).
  subtitle?: string;
  // A generic block (a form of the library), not a technology.
  generic?: true;
}

// The palette's sections, in order.
export const CATALOG_GROUPS = [
  "Основные",
  "Базы данных",
  "Очереди и брокеры",
  "Хранилища",
  "Кэш",
  "Поиск и аналитика",
  "Сеть и шлюзы",
  "Безопасность и доступ",
  "Наблюдаемость",
  "Оркестрация и данные",
  "Платформы и CI/CD",
  "Приложения и фреймворки",
  "Люди и устройства",
  "Блок-схема",
] as const;
export type CatalogGroup = (typeof CATALOG_GROUPS)[number];

type Entry = Omit<CatalogBlock, "group" | "generic">;

const generic = (group: CatalogGroup, entries: Entry[]): CatalogBlock[] =>
  entries.map((entry) => ({ ...entry, group, generic: true }));

const tech = (group: CatalogGroup, entries: Entry[]): CatalogBlock[] =>
  entries.map((entry) => ({ ...entry, group }));

// Generic blocks first: one per library form (and «Внешняя система»).
const GENERIC: CatalogBlock[] = [
  ...generic("Основные", [
    {
      id: "service",
      name: "Сервис",
      kind: "service",
      aliases: [
        "service",
        "микросервис",
        "microservice",
        "приложение",
        "application",
        "app",
        "апи",
        "api",
        "бэкенд",
        "бекенд",
        "backend",
        "веб-приложение",
        "web app",
        "модуль",
      ],
    },
    {
      id: "database",
      name: "База данных",
      kind: "database",
      aliases: ["бд", "субд", "база", "db", "database", "dbms", "rdbms", "sql"],
    },
    {
      id: "queue",
      name: "Очередь",
      kind: "queue",
      aliases: [
        "queue",
        "mq",
        "message queue",
        "очередь сообщений",
        "брокер",
        "broker",
        "шина",
        "bus",
        "топик",
        "topic",
      ],
    },
    {
      id: "storage",
      name: "Хранилище",
      kind: "storage",
      aliases: [
        "storage",
        "файлы",
        "files",
        "файловое хранилище",
        "объектное хранилище",
        "object storage",
        "bucket",
        "бакет",
        "диск",
        "disk",
        "nas",
        "blob",
      ],
    },
    {
      id: "cache",
      name: "Кэш",
      kind: "cache",
      aliases: ["кеш", "cache", "кэширование", "in-memory"],
    },
    {
      id: "server",
      name: "Сервер",
      kind: "server",
      aliases: [
        "server",
        "хост",
        "host",
        "vm",
        "вм",
        "виртуальная машина",
        "virtual machine",
        "bare metal",
        "железо",
      ],
    },
    {
      id: "balancer",
      name: "Балансировщик",
      kind: "balancer",
      aliases: [
        "balancer",
        "load balancer",
        "балансировщик нагрузки",
        "балансер",
        "lb",
        "ingress",
        "прокси",
        "proxy",
        "reverse proxy",
      ],
    },
    {
      id: "user",
      name: "Пользователь",
      kind: "user",
      aliases: [
        "user",
        "юзер",
        "человек",
        "person",
        "клиент",
        "client",
        "актор",
        "actor",
        "оператор",
        "operator",
        "сотрудник",
        "employee",
      ],
    },
    {
      id: "external",
      name: "Внешняя система",
      kind: "service",
      preset: "solid-gray",
      aliases: [
        "external",
        "external system",
        "внешний сервис",
        "external service",
        "смежная система",
        "сторонняя система",
        "third party",
        "партнёр",
        "partner",
        "интеграция",
        "integration",
        "контрагент",
      ],
    },
    {
      id: "cloud",
      name: "Облако",
      kind: "cloud",
      aliases: [
        "cloud",
        "облачный провайдер",
        "aws",
        "azure",
        "gcp",
        "yandex cloud",
        "яндекс облако",
        "vk cloud",
      ],
    },
    {
      // Not «Контейнер»: that is the box holding blocks.
      id: "container",
      name: "Контейнер приложения",
      kind: "container",
      aliases: ["container", "контейнер", "pod", "под", "образ", "image"],
    },
  ]),
  ...generic("Сеть и шлюзы", [
    { id: "router", name: "Роутер", kind: "router", aliases: ["router", "маршрутизатор"] },
    { id: "switch", name: "Коммутатор", kind: "switch", aliases: ["switch", "свитч", "свич"] },
    {
      id: "internet",
      name: "Интернет",
      kind: "internet",
      aliases: ["internet", "сеть", "network", "web", "www", "веб", "внешняя сеть"],
    },
  ]),
  ...generic("Безопасность и доступ", [
    {
      id: "firewall",
      name: "Файрвол",
      kind: "firewall",
      aliases: [
        "firewall",
        "межсетевой экран",
        "мсэ",
        "брандмауэр",
        "фаервол",
        "waf",
        "ngfw",
        "iptables",
      ],
    },
  ]),
  ...generic("Люди и устройства", [
    {
      id: "users",
      name: "Группа пользователей",
      kind: "users",
      aliases: [
        "users",
        "пользователи",
        "люди",
        "people",
        "команда",
        "team",
        "группа",
        "group",
        "клиенты",
        "customers",
        "отдел",
      ],
    },
    {
      id: "computer",
      name: "Компьютер",
      kind: "computer",
      aliases: [
        "computer",
        "пк",
        "pc",
        "desktop",
        "десктоп",
        "монитор",
        "рабочая станция",
        "workstation",
        "арм",
        "браузер",
        "browser",
      ],
    },
    { id: "laptop", name: "Ноутбук", kind: "laptop", aliases: ["laptop", "notebook", "ноут"] },
    {
      id: "phone",
      name: "Телефон",
      kind: "phone",
      aliases: [
        "phone",
        "mobile",
        "смартфон",
        "smartphone",
        "мобильный",
        "мобильное приложение",
        "mobile app",
        "ios",
        "android",
        "планшет",
        "tablet",
      ],
    },
  ]),
  ...generic("Блок-схема", [
    {
      id: "process",
      name: "Шаг",
      kind: "process",
      preset: "solid-blue",
      aliases: ["процесс", "process", "действие", "action", "step", "этап"],
    },
    {
      id: "decision",
      name: "Решение",
      kind: "decision",
      preset: "solid-yellow",
      aliases: ["decision", "условие", "condition", "ромб", "если", "if", "развилка", "ветвление"],
    },
    {
      id: "document",
      name: "Документ",
      kind: "document",
      preset: "solid-gray",
      aliases: ["document", "отчёт", "report", "файл", "file", "doc"],
    },
    {
      id: "terminator",
      name: "Начало и конец",
      kind: "terminator",
      preset: "solid-gray",
      aliases: ["начало", "конец", "старт", "стоп", "start", "end", "stop", "terminator"],
    },
    {
      id: "manual-input",
      name: "Ручной ввод",
      kind: "manual-input",
      preset: "solid-gray",
      aliases: ["manual input", "ввод", "input", "ввод данных", "форма", "form"],
    },
  ]),
];

// Technologies. Icons are Iconify ids checked against the API: `logos:`
// first (square marks, the «-icon» variants), `simple-icons:` or `devicon:`
// where `logos:` has none or only a wide wordmark; none where no set has one.
const TECHNOLOGIES: CatalogBlock[] = [
  ...tech("Базы данных", [
    {
      id: "postgresql",
      name: "PostgreSQL",
      kind: "database",
      icon: "logos:postgresql",
      preset: "solid-blue",
      subtitle: "база данных",
      aliases: [
        "postgres",
        "постгрес",
        "постгре",
        "постгрескл",
        "pg",
        "пг",
        "psql",
        "pgsql",
        "postgres pro",
        "постгрес про",
      ],
    },
    {
      id: "mysql",
      name: "MySQL",
      kind: "database",
      icon: "logos:mysql-icon",
      preset: "solid-blue",
      subtitle: "база данных",
      aliases: ["майскл", "мускул", "my sql"],
    },
    {
      id: "mariadb",
      name: "MariaDB",
      kind: "database",
      icon: "logos:mariadb-icon",
      preset: "solid-blue",
      subtitle: "база данных",
      aliases: ["maria", "мария", "мариадб"],
    },
    {
      id: "oracle",
      name: "Oracle",
      kind: "database",
      icon: "simple-icons:oracle",
      preset: "solid-red",
      subtitle: "база данных",
      aliases: ["оракл", "оракле", "oracle db", "oracle database"],
    },
    {
      id: "mssql",
      name: "MS SQL Server",
      kind: "database",
      icon: "devicon:microsoftsqlserver",
      preset: "solid-red",
      subtitle: "база данных",
      aliases: ["mssql", "sql server", "microsoft sql server", "мсскл", "мс скл", "t-sql", "tsql"],
    },
    {
      id: "mongodb",
      name: "MongoDB",
      kind: "database",
      icon: "logos:mongodb-icon",
      preset: "solid-green",
      subtitle: "документная база",
      aliases: ["mongo", "монго", "монгодб"],
    },
    {
      id: "cassandra",
      name: "Cassandra",
      kind: "database",
      icon: "logos:cassandra",
      preset: "solid-blue",
      subtitle: "база данных",
      aliases: ["кассандра", "apache cassandra", "scylla", "scylladb"],
    },
    {
      id: "clickhouse",
      name: "ClickHouse",
      kind: "database",
      icon: "simple-icons:clickhouse",
      preset: "solid-yellow",
      subtitle: "аналитическая база",
      aliases: ["кликхаус", "клик хаус"],
    },
    {
      id: "greenplum",
      name: "Greenplum",
      kind: "database",
      preset: "solid-green",
      subtitle: "аналитическая база",
      aliases: ["гринплам", "гринплум", "arenadata"],
    },
    {
      id: "sqlite",
      name: "SQLite",
      kind: "database",
      icon: "logos:sqlite",
      preset: "solid-blue",
      subtitle: "база данных",
      aliases: ["sqlite3", "скулайт", "эскьюлайт"],
    },
  ]),
  ...tech("Очереди и брокеры", [
    {
      id: "kafka",
      name: "Kafka",
      kind: "queue",
      icon: "logos:kafka-icon",
      preset: "solid-gray",
      subtitle: "брокер сообщений",
      aliases: ["кафка", "apache kafka"],
    },
    {
      id: "rabbitmq",
      name: "RabbitMQ",
      kind: "queue",
      icon: "logos:rabbitmq-icon",
      preset: "solid-orange",
      subtitle: "брокер сообщений",
      aliases: ["rabbit", "кролик", "рэббит", "раббит", "рабит"],
    },
    {
      id: "nats",
      name: "NATS",
      kind: "queue",
      icon: "logos:nats-icon",
      preset: "solid-green",
      subtitle: "брокер сообщений",
      aliases: ["натс", "jetstream"],
    },
    {
      id: "activemq",
      name: "ActiveMQ",
      kind: "queue",
      preset: "solid-purple",
      subtitle: "брокер сообщений",
      aliases: ["активмкью", "активмк", "apache activemq", "artemis"],
    },
    {
      id: "pulsar",
      name: "Apache Pulsar",
      kind: "queue",
      icon: "simple-icons:apachepulsar",
      preset: "solid-blue",
      subtitle: "брокер сообщений",
      aliases: ["pulsar", "пульсар"],
    },
  ]),
  ...tech("Хранилища", [
    {
      id: "s3",
      name: "Amazon S3",
      kind: "storage",
      icon: "logos:aws-s3",
      preset: "solid-green",
      subtitle: "объектное хранилище",
      aliases: ["s3", "с3", "aws s3", "simple storage service"],
    },
    {
      id: "minio",
      name: "MinIO",
      kind: "storage",
      icon: "simple-icons:minio",
      preset: "solid-red",
      subtitle: "объектное хранилище",
      aliases: ["минио"],
    },
    {
      id: "ceph",
      name: "Ceph",
      kind: "storage",
      icon: "simple-icons:ceph",
      preset: "solid-red",
      subtitle: "распределённое хранилище",
      aliases: ["цеф", "сеф", "rados"],
    },
    {
      id: "hdfs",
      name: "Hadoop HDFS",
      kind: "storage",
      icon: "logos:hadoop",
      preset: "solid-yellow",
      subtitle: "распределённая файловая система",
      aliases: ["hadoop", "hdfs", "хадуп", "хдфс"],
    },
  ]),
  ...tech("Кэш", [
    {
      id: "redis",
      name: "Redis",
      kind: "cache",
      icon: "logos:redis",
      preset: "solid-red",
      subtitle: "кэш",
      aliases: ["редис", "редиска", "valkey", "keydb"],
    },
    {
      id: "memcached",
      name: "Memcached",
      kind: "cache",
      icon: "logos:memcached",
      preset: "solid-green",
      subtitle: "кэш",
      aliases: ["memcache", "мемкеш", "мемкэш"],
    },
  ]),
  ...tech("Поиск и аналитика", [
    {
      id: "elasticsearch",
      name: "Elasticsearch",
      kind: "database",
      icon: "logos:elasticsearch",
      preset: "solid-yellow",
      subtitle: "поисковый движок",
      aliases: ["elastic", "эластик", "эластиксерч", "es"],
    },
    {
      id: "opensearch",
      name: "OpenSearch",
      kind: "database",
      icon: "logos:opensearch-icon",
      preset: "solid-blue",
      subtitle: "поисковый движок",
      aliases: ["опенсерч", "open search"],
    },
    {
      id: "trino",
      name: "Trino",
      kind: "service",
      icon: "simple-icons:trino",
      preset: "solid-purple",
      subtitle: "SQL-движок",
      aliases: ["трино", "presto", "престо", "prestosql"],
    },
    {
      id: "superset",
      name: "Apache Superset",
      kind: "service",
      icon: "simple-icons:apachesuperset",
      preset: "solid-blue",
      subtitle: "BI-платформа",
      aliases: ["superset", "суперсет"],
    },
  ]),
  ...tech("Сеть и шлюзы", [
    {
      id: "nginx",
      name: "Nginx",
      kind: "balancer",
      icon: "logos:nginx",
      preset: "solid-green",
      subtitle: "веб-сервер и прокси",
      aliases: ["энджинкс", "нджинкс", "нгинкс", "engine x", "nginx ingress"],
    },
    {
      id: "haproxy",
      name: "HAProxy",
      kind: "balancer",
      icon: "devicon:haproxy",
      preset: "solid-blue",
      subtitle: "балансировщик",
      aliases: ["хапрокси", "ha proxy"],
    },
    {
      id: "envoy",
      name: "Envoy",
      kind: "balancer",
      icon: "simple-icons:envoyproxy",
      preset: "solid-purple",
      subtitle: "прокси",
      aliases: ["envoy proxy", "энвой"],
    },
    {
      id: "traefik",
      name: "Traefik",
      kind: "balancer",
      icon: "logos:traefik-proxy-icon",
      preset: "solid-blue",
      subtitle: "прокси",
      aliases: ["трафик", "траефик", "traefik proxy"],
    },
    {
      id: "kong",
      name: "Kong",
      kind: "balancer",
      icon: "logos:kong-icon",
      preset: "solid-green",
      subtitle: "API-шлюз",
      aliases: ["конг", "kong gateway"],
    },
    {
      id: "cloudflare",
      name: "Cloudflare",
      kind: "cloud",
      icon: "logos:cloudflare-icon",
      preset: "solid-orange",
      subtitle: "CDN",
      aliases: ["клаудфлер", "клаудфлэр"],
    },
    {
      id: "istio",
      name: "Istio",
      kind: "service",
      icon: "simple-icons:istio",
      preset: "solid-blue",
      subtitle: "service mesh",
      aliases: ["истио"],
    },
    {
      id: "consul",
      name: "Consul",
      kind: "service",
      icon: "logos:consul",
      preset: "solid-red",
      subtitle: "service discovery",
      aliases: ["консул"],
    },
  ]),
  ...tech("Безопасность и доступ", [
    {
      id: "keycloak",
      name: "Keycloak",
      kind: "service",
      icon: "simple-icons:keycloak",
      preset: "solid-blue",
      subtitle: "единый вход",
      aliases: ["кейклок", "кейклоак", "кийклок"],
    },
    {
      id: "vault",
      name: "Vault",
      kind: "service",
      icon: "logos:vault-icon",
      preset: "solid-yellow",
      subtitle: "секреты",
      aliases: ["волт", "hashicorp vault"],
    },
    {
      id: "ldap",
      name: "LDAP / Active Directory",
      kind: "database",
      preset: "solid-gray",
      subtitle: "каталог пользователей",
      aliases: ["ldap", "лдап", "active directory", "ad", "актив директори", "freeipa"],
    },
  ]),
  ...tech("Наблюдаемость", [
    {
      id: "prometheus",
      name: "Prometheus",
      kind: "service",
      icon: "logos:prometheus",
      preset: "solid-orange",
      subtitle: "метрики",
      aliases: ["прометей", "прометеус", "prom"],
    },
    {
      id: "grafana",
      name: "Grafana",
      kind: "service",
      icon: "logos:grafana",
      preset: "solid-orange",
      subtitle: "дашборды",
      aliases: ["графана"],
    },
    {
      id: "loki",
      name: "Loki",
      kind: "service",
      icon: "devicon:grafanaloki",
      preset: "solid-yellow",
      subtitle: "логи",
      aliases: ["локи", "grafana loki"],
    },
    {
      id: "jaeger",
      name: "Jaeger",
      kind: "service",
      icon: "simple-icons:jaeger",
      preset: "solid-blue",
      subtitle: "трассировка",
      aliases: ["егерь", "йегер", "ягер", "джагер"],
    },
    {
      id: "sentry",
      name: "Sentry",
      kind: "service",
      icon: "logos:sentry-icon",
      preset: "solid-purple",
      subtitle: "ошибки",
      aliases: ["сентри"],
    },
    {
      id: "kibana",
      name: "Kibana",
      kind: "service",
      icon: "logos:kibana",
      preset: "solid-red",
      subtitle: "логи",
      aliases: ["кибана"],
    },
    {
      id: "elk",
      name: "ELK Stack",
      kind: "service",
      icon: "simple-icons:elasticstack",
      preset: "solid-yellow",
      subtitle: "логи",
      aliases: ["elk", "елк", "элк", "elastic stack", "logstash", "логсташ"],
    },
    {
      id: "opentelemetry",
      name: "OpenTelemetry",
      kind: "service",
      icon: "logos:opentelemetry-icon",
      preset: "solid-blue",
      subtitle: "телеметрия",
      aliases: ["otel", "отел", "опентелеметри"],
    },
    {
      id: "zabbix",
      name: "Zabbix",
      kind: "service",
      icon: "logos:zabbix",
      preset: "solid-red",
      subtitle: "мониторинг",
      aliases: ["заббикс", "забикс"],
    },
  ]),
  ...tech("Оркестрация и данные", [
    {
      id: "airflow",
      name: "Airflow",
      kind: "service",
      icon: "logos:airflow-icon",
      preset: "solid-blue",
      subtitle: "оркестрация задач",
      aliases: ["эирфлоу", "эйрфлоу", "аирфлоу", "apache airflow"],
    },
    {
      id: "dbt",
      name: "dbt",
      kind: "service",
      icon: "logos:dbt-icon",
      preset: "solid-orange",
      subtitle: "трансформации данных",
      aliases: ["дбт", "data build tool"],
    },
    {
      id: "spark",
      name: "Apache Spark",
      kind: "service",
      icon: "logos:apache-spark",
      preset: "solid-orange",
      subtitle: "обработка данных",
      aliases: ["spark", "спарк", "pyspark", "пайспарк"],
    },
  ]),
  ...tech("Платформы и CI/CD", [
    {
      id: "kubernetes",
      name: "Kubernetes",
      kind: "container",
      icon: "logos:kubernetes",
      preset: "solid-blue",
      subtitle: "оркестрация контейнеров",
      aliases: ["k8s", "кубер", "кубернетес", "кубернетис", "kube", "k3s"],
    },
    {
      id: "openshift",
      name: "OpenShift",
      kind: "container",
      icon: "logos:openshift",
      preset: "solid-red",
      subtitle: "платформа контейнеров",
      aliases: ["опеншифт", "okd"],
    },
    {
      id: "docker",
      name: "Docker",
      kind: "container",
      icon: "logos:docker-icon",
      preset: "solid-blue",
      subtitle: "контейнеры",
      aliases: ["докер", "docker compose", "докер компоуз"],
    },
    {
      id: "helm",
      name: "Helm",
      kind: "container",
      icon: "logos:helm",
      preset: "solid-blue",
      subtitle: "пакеты Kubernetes",
      aliases: ["хелм", "helm chart"],
    },
    {
      id: "terraform",
      name: "Terraform",
      kind: "service",
      icon: "logos:terraform-icon",
      preset: "solid-purple",
      subtitle: "инфраструктура как код",
      aliases: ["терраформ", "tf", "opentofu"],
    },
    {
      id: "ansible",
      name: "Ansible",
      kind: "service",
      icon: "logos:ansible",
      preset: "solid-red",
      subtitle: "конфигурация",
      aliases: ["ансибл", "ансибле", "playbook", "плейбук"],
    },
    {
      id: "gitlab",
      name: "GitLab",
      kind: "service",
      icon: "logos:gitlab-icon",
      preset: "solid-orange",
      subtitle: "репозиторий и CI/CD",
      aliases: ["гитлаб", "гит лаб", "gitlab ci"],
    },
    {
      id: "github",
      name: "GitHub",
      kind: "service",
      icon: "logos:github-icon",
      preset: "solid-gray",
      subtitle: "репозиторий и CI/CD",
      aliases: ["гитхаб", "гит хаб", "github actions"],
    },
    {
      id: "jenkins",
      name: "Jenkins",
      kind: "service",
      icon: "logos:jenkins",
      preset: "solid-red",
      subtitle: "CI/CD",
      aliases: ["дженкинс", "женкинс"],
    },
    {
      id: "argocd",
      name: "Argo CD",
      kind: "service",
      icon: "logos:argo-icon",
      preset: "solid-orange",
      subtitle: "GitOps",
      aliases: ["argo", "арго", "арго сд"],
    },
  ]),
  ...tech("Приложения и фреймворки", [
    {
      id: "nodejs",
      name: "Node.js",
      kind: "service",
      icon: "logos:nodejs-icon",
      preset: "solid-green",
      subtitle: "сервис",
      aliases: ["node", "нода", "нод", "ноджс", "js", "express", "nestjs"],
    },
    {
      id: "java",
      name: "Java",
      kind: "service",
      icon: "logos:java",
      preset: "solid-orange",
      subtitle: "сервис",
      aliases: ["джава", "ява", "jvm", "jdk"],
    },
    {
      id: "spring",
      name: "Spring Boot",
      kind: "service",
      icon: "logos:spring-icon",
      preset: "solid-green",
      subtitle: "сервис",
      aliases: ["spring", "спринг", "спринг бут", "springboot"],
    },
    {
      id: "python",
      name: "Python",
      kind: "service",
      icon: "logos:python",
      preset: "solid-blue",
      subtitle: "сервис",
      aliases: ["питон", "пайтон", "py", "django", "fastapi", "flask"],
    },
    {
      id: "go",
      name: "Go",
      kind: "service",
      icon: "logos:go",
      preset: "solid-blue",
      subtitle: "сервис",
      aliases: ["golang", "го", "голанг"],
    },
    {
      id: "react",
      name: "React",
      kind: "computer",
      icon: "logos:react",
      preset: "solid-blue",
      subtitle: "фронтенд",
      aliases: ["реакт", "reactjs", "nextjs", "next.js"],
    },
    {
      id: "1c",
      name: "1С:Предприятие",
      kind: "service",
      preset: "solid-yellow",
      subtitle: "учётная система",
      aliases: ["1с", "1c", "один эс", "1c enterprise", "1с erp", "1с бухгалтерия"],
    },
    {
      id: "sap",
      name: "SAP",
      kind: "service",
      icon: "logos:sap",
      preset: "solid-blue",
      subtitle: "ERP",
      aliases: ["сап", "sap erp", "s/4hana", "s4hana"],
    },
  ]),
];

export const CATALOG: readonly CatalogBlock[] = [...GENERIC, ...TECHNOLOGIES];

const BY_ID = new Map(CATALOG.map((block) => [block.id, block]));

export function catalogBlock(id: string): CatalogBlock | undefined {
  return BY_ID.get(id);
}

export interface CatalogSection {
  name: CatalogGroup;
  blocks: CatalogBlock[];
}

// The palette's «Блоки» tab: the sections in order, generic blocks first in
// each, empty ones left out.
export function catalogGroups(): CatalogSection[] {
  return CATALOG_GROUPS.map((name) => ({
    name,
    blocks: CATALOG.filter((block) => block.group === name),
  })).filter((section) => section.blocks.length > 0);
}

// --- text ---

// Lower case, «ё» as «е», single spaces.
export function foldText(text: string): string {
  return text.toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ").trim();
}

// Letters and digits only («Node.js» → «nodejs», «ms sql» → «mssql»).
const compact = (folded: string) => folded.replace(/[^\p{L}\p{N}]+/gu, "");

const wordsOf = (folded: string) => [...folded.matchAll(/[\p{L}\p{N}]+/gu)];

// The same keys on the other layout: Russian ЙЦУКЕН ↔ US QWERTY.
const US = "qwertyuiop[]asdfghjkl;'zxcvbnm,.`";
const RU = "йцукенгшщзхъфывапролджэячсмитьбюё";
const RU_TO_US = new Map([...RU].map((ch, i) => [ch, US[i] as string]));
const US_TO_RU = new Map([...US].map((ch, i) => [ch, RU[i] as string]));

// The query as if typed on the other layout («зщыепкуы» → «postgres»,
// «rfanrf» → «кафка»); null when it has letters of both scripts or none.
export function swapLayout(query: string): string | null {
  const text = query.toLowerCase();
  const cyrillic = /[а-яё]/.test(text);
  const latin = /[a-z]/.test(text);
  if (cyrillic === latin) return null;
  const map = cyrillic ? RU_TO_US : US_TO_RU;
  return [...text].map((ch) => map.get(ch) ?? ch).join("");
}

// --- search ---

export interface CatalogMatch {
  block: CatalogBlock;
  // Character ranges of the name to set in bold.
  marks: [number, number][];
  // The alias it was found by, when not by its name.
  alias?: string;
}

interface Keys {
  name: string;
  nameCompact: string;
  words: RegExpExecArray[];
  aliases: { text: string; folded: string; compact: string }[];
  subtitle: string;
}

const KEYS = new Map<CatalogBlock, Keys>(
  CATALOG.map((block) => {
    const name = foldText(block.name);
    return [
      block,
      {
        name,
        nameCompact: compact(name),
        words: wordsOf(name),
        aliases: block.aliases.map((text) => {
          const folded = foldText(text);
          return { text, folded, compact: compact(folded) };
        }),
        subtitle: foldText(block.subtitle ?? ""),
      },
    ];
  }),
);

// The range of `name` holding its letters and digits number `from`…`to`
// (exclusive) — for marks found on the compact form.
function compactRange(name: string, from: number, to: number): [number, number] {
  let count = 0;
  let start = 0;
  for (let i = 0; i < name.length; i++) {
    if (!/[\p{L}\p{N}]/u.test(name[i] as string)) continue;
    if (count === from) start = i;
    count++;
    if (count === to) return [start, i + 1];
  }
  return [start, name.length];
}

// Tiers, best first: the exact name, the name's start, an alias (exact,
// then its start), a word inside the name, first letters, a part of the
// name or an alias, then the kind word («логи» finds Loki, Kibana, ELK).
const EXACT = 7;
const NAME_PREFIX = 6;
const ALIAS = 5;
const WORD = 4;
const INITIALS = 3;
const PART = 2;
const SUBTITLE = 1;

interface Score {
  tier: number;
  // Within a tier: an exact alias before an alias's start, a part of the
  // name before a part of an alias.
  sub: number;
  marks: [number, number][];
  alias?: string;
}

// `q` is folded and not empty.
function scoreBlock(keys: Keys, q: string): Score | null {
  // Without its signs («node js» is «Node.js»), from two characters on.
  const letters = compact(q);
  const qc = letters.length > 1 ? letters : "";
  if (keys.name === q || (qc !== "" && keys.nameCompact === qc)) {
    return { tier: EXACT, sub: 0, marks: [[0, keys.name.length]] };
  }
  if (keys.name.startsWith(q)) return { tier: NAME_PREFIX, sub: 0, marks: [[0, q.length]] };
  if (qc !== "" && keys.nameCompact.startsWith(qc)) {
    return { tier: NAME_PREFIX, sub: 0, marks: [compactRange(keys.name, 0, qc.length)] };
  }
  let alias: Score | null = null;
  for (const a of keys.aliases) {
    if (a.folded === q || (qc !== "" && a.compact === qc)) {
      return { tier: ALIAS, sub: 1, marks: [], alias: a.text };
    }
    if (!alias && (a.folded.startsWith(q) || (qc !== "" && a.compact.startsWith(qc)))) {
      alias = { tier: ALIAS, sub: 0, marks: [], alias: a.text };
    }
  }
  if (alias) return alias;
  for (const word of keys.words.slice(1)) {
    const at = word.index ?? 0;
    if (keys.name.startsWith(q, at)) return { tier: WORD, sub: 0, marks: [[at, at + q.length]] };
  }
  const initials = q.replace(/\s+/g, "");
  if (initials.length > 1 && initials.length <= keys.words.length) {
    if ([...initials].every((ch, i) => keys.words[i]?.[0].startsWith(ch))) {
      const marks = keys.words
        .slice(0, initials.length)
        .map((w): [number, number] => [w.index ?? 0, (w.index ?? 0) + 1]);
      return { tier: INITIALS, sub: 0, marks };
    }
  }
  const at = keys.name.indexOf(q);
  if (at >= 0) return { tier: PART, sub: 1, marks: [[at, at + q.length]] };
  if (qc !== "" && keys.nameCompact.includes(qc)) {
    const from = keys.nameCompact.indexOf(qc);
    return { tier: PART, sub: 1, marks: [compactRange(keys.name, from, from + qc.length)] };
  }
  for (const a of keys.aliases) {
    if (a.folded.includes(q) || (qc !== "" && a.compact.includes(qc))) {
      return { tier: PART, sub: 0, marks: [], alias: a.text };
    }
  }
  const sub = keys.subtitle;
  if (wordsOf(sub).some((w) => sub.startsWith(q, w.index ?? 0))) {
    return { tier: SUBTITLE, sub: 0, marks: [] };
  }
  return null;
}

// Higher keys first.
function compareKeys(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (b[i] ?? 0) - (a[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

// Blocks for a query, best first (see the tiers above), ties in the
// catalog's order. What the query finds as typed comes first, then what it
// finds typed on the other layout (tried from two characters on: «зщыепкуы»
// is «postgres»). An empty query gives the whole catalog.
export function searchCatalog(query: string, limit = Number.POSITIVE_INFINITY): CatalogMatch[] {
  const q = foldText(query);
  if (!q) return CATALOG.slice(0, limit).map((block) => ({ block, marks: [] }));
  // Not a swap that starts with a sign («бд» → «,l»).
  const swapped = q.length > 1 ? swapLayout(q) : null;
  const variants = swapped && /^[\p{L}\p{N}]/u.test(swapped) ? [q, foldText(swapped)] : [q];
  const scored: { match: CatalogMatch; key: number[] }[] = [];
  for (const [index, block] of CATALOG.entries()) {
    const keys = KEYS.get(block) as Keys;
    let best: { score: Score; key: number[] } | null = null;
    for (const [v, variant] of variants.entries()) {
      const score = scoreBlock(keys, variant);
      if (!score) continue;
      const key = [v === 0 ? 1 : 0, score.tier, score.sub, -index];
      if (!best || compareKeys(key, best.key) < 0) best = { score, key };
    }
    if (!best) continue;
    const { marks, alias } = best.score;
    scored.push({ match: { block, marks, ...(alias && { alias }) }, key: best.key });
  }
  return scored
    .sort((a, b) => compareKeys(a.key, b.key))
    .slice(0, limit)
    .map((s) => s.match);
}

// --- the smart block ---

// Common words that name a block only as its whole name: «Интернет» is the
// internet, «Интернет-магазин» is not; «Клиент» is a user, «HTTP client»
// is not.
const LOOSE = new Set(
  [
    "база",
    "сеть",
    "network",
    "web",
    "веб",
    "www",
    "интернет",
    "internet",
    "клиент",
    "client",
    "клиенты",
    "customers",
    "группа",
    "group",
    "команда",
    "team",
    "люди",
    "people",
    "отдел",
    "человек",
    "person",
    "оператор",
    "operator",
    "сотрудник",
    "employee",
    "под",
    "образ",
    "image",
    "файлы",
    "files",
    "файл",
    "file",
    "диск",
    "disk",
    "форма",
    "form",
    "ввод",
    "input",
    "начало",
    "конец",
    "старт",
    "стоп",
    "start",
    "end",
    "stop",
    "если",
    "if",
    "условие",
    "condition",
    "действие",
    "action",
    "этап",
    "step",
    "шаг",
    "процесс",
    "process",
    "решение",
    "decision",
    "документ",
    "document",
    "doc",
    "отчёт",
    "report",
    "ромб",
    "монитор",
    "браузер",
    "browser",
    "desktop",
    "хост",
    "host",
    "железо",
    "интеграция",
    "integration",
    "партнёр",
    "partner",
    "контрагент",
    "bucket",
    "blob",
    "sql",
    "es",
    "ad",
    "js",
    "py",
    "tf",
    "go",
    "го",
  ].map(foldText),
);

interface MatchKeys {
  // Name and aliases as words joined by single spaces, and compact.
  words: Set<string>;
  compact: Set<string>;
}

const MATCH_KEYS = new Map<CatalogBlock, MatchKeys>(
  CATALOG.map((block) => {
    const texts = [block.name, ...block.aliases].map(foldText);
    return [
      block,
      {
        words: new Set(
          texts.map((t) =>
            wordsOf(t)
              .map((w) => w[0])
              .join(" "),
          ),
        ),
        compact: new Set(texts.map(compact).filter(Boolean)),
      },
    ];
  }),
);

function matchWords(tokens: readonly string[]): CatalogBlock | null {
  if (tokens.length === 0) return null;
  const whole = tokens.join(" ");
  let best: { block: CatalogBlock; key: number[] } | null = null;
  for (const [index, block] of CATALOG.entries()) {
    const keys = MATCH_KEYS.get(block) as MatchKeys;
    const kind = block.generic ? 0 : 1;
    let key: number[] | null = null;
    if (keys.words.has(whole) || keys.compact.has(tokens.join(""))) {
      key = [2, kind, tokens.length, 0, -index];
    } else {
      // A word or a run of up to three words in it.
      for (let n = Math.min(3, tokens.length - 1); n >= 1 && !key; n--) {
        for (let start = 0; start + n <= tokens.length && !key; start++) {
          const run = tokens.slice(start, start + n);
          const words = run.join(" ");
          if (LOOSE.has(words)) continue;
          if (keys.words.has(words) || (n > 1 && keys.compact.has(run.join("")))) {
            key = [1, kind, n, -start, -index];
          }
        }
      }
    }
    if (key && (!best || compareKeys(key, best.key) < 0)) best = { block, key };
  }
  return best?.block ?? null;
}

// The block a typed block name stands for, when it says so plainly: the
// whole name is a block's name or alias («Postgres» → PostgreSQL), or a word
// or a run of words in it is («БД заказов» → База данных, «Kafka cluster» →
// Kafka, «Orders DB (Postgres)» → PostgreSQL) — a technology before a
// generic block, more words before fewer, earlier before later; common
// words count only as the whole name (`LOOSE`). Null when nothing is a
// confident match: no guessing from a part of a word. The name as if typed
// on the other layout is tried last.
export function catalogMatch(name: string): CatalogBlock | null {
  const folded = foldText(name);
  const found = matchWords(wordsOf(folded).map((w) => w[0]));
  if (found) return found;
  const swapped = swapLayout(folded);
  return swapped ? matchWords(wordsOf(foldText(swapped)).map((w) => w[0])) : null;
}
