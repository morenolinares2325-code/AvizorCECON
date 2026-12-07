# AvizorCECON

**CECON · Centro de Coordinación y Control de Emergencias de Renfe**  
Plataforma web privada para operadores del centro de seguridad ferroviaria.

---

## Módulos

| Módulo | Descripción |
|--------|-------------|
| 🗺️ Mapa Ferroviario | Mapa interactivo con trenes en tiempo real, estaciones Adif, eventos y feed Twitter |
| 📋 Informes | Generación de informes de incidencias de vigilantes |
| 📅 Operativa del día | Consulta y gestión de operativas diarias |
| 🤖 Asistente IA | Consultas sobre normativa ferroviaria, alarmas Integra y emergencias |

---

## Configuración inicial (obligatoria)

### 1. Supabase — Base de datos en la nube

1. Ve a [supabase.com](https://supabase.com) → **New project**
2. Anota la **Project URL** y la **anon/public key** del dashboard
3. Abre `js/config.js` y reemplaza:
   ```javascript
   const SUPABASE_URL  = 'https://TU_PROYECTO.supabase.co';
   const SUPABASE_ANON = 'TU_CLAVE_ANON_PUBLICA';
   ```

4. En Supabase → SQL Editor, ejecuta este script para crear las tablas:

```sql
-- Perfiles de usuario
CREATE TABLE profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users NOT NULL UNIQUE,
  name TEXT NOT NULL,
  dni TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  role TEXT DEFAULT 'operator',   -- 'operator' | 'admin'
  status TEXT DEFAULT 'pending',  -- 'pending' | 'approved' | 'rejected'
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Incidencias
CREATE TABLE incidents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  guard_name TEXT NOT NULL,
  incident_dt TIMESTAMPTZ NOT NULL,
  type TEXT NOT NULL,
  post TEXT,
  description TEXT NOT NULL,
  generated_text TEXT,
  created_by UUID REFERENCES auth.users,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Operativas del día
CREATE TABLE operations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  op_date DATE NOT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  created_by UUID REFERENCES auth.users,
  created_by_name TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Eventos del mapa
CREATE TABLE map_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  type TEXT NOT NULL,
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  label TEXT,
  created_by UUID REFERENCES auth.users,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Documentos de contexto para el asistente IA
CREATE TABLE ai_context_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  filename TEXT NOT NULL,
  content TEXT NOT NULL,
  uploaded_by UUID REFERENCES auth.users,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Caché del feed Twitter/X
CREATE TABLE feed_cache (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source TEXT NOT NULL,  -- 'inforenfe' | 'infoadif' | 'hash'
  author TEXT,
  text TEXT NOT NULL,
  tweet_at TIMESTAMPTZ,
  severity TEXT DEFAULT 'green',  -- 'green' | 'yellow' | 'red'
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Configuración general
CREATE TABLE app_config (
  key TEXT PRIMARY KEY,
  value JSONB
);

-- Row Level Security — solo usuarios autenticados
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE incidents ENABLE ROW LEVEL SECURITY;
ALTER TABLE operations ENABLE ROW LEVEL SECURITY;
ALTER TABLE map_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_context_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE feed_cache ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_config ENABLE ROW LEVEL SECURITY;

-- Políticas: solo usuarios autenticados
CREATE POLICY "auth_read" ON profiles FOR SELECT TO authenticated USING (true);
CREATE POLICY "auth_read" ON incidents FOR SELECT TO authenticated USING (true);
CREATE POLICY "auth_insert" ON incidents FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "auth_delete" ON incidents FOR DELETE TO authenticated USING (true);
CREATE POLICY "auth_read" ON operations FOR SELECT TO authenticated USING (true);
CREATE POLICY "auth_insert" ON operations FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "auth_delete" ON operations FOR DELETE TO authenticated USING (true);
CREATE POLICY "auth_read" ON map_events FOR SELECT TO authenticated USING (true);
CREATE POLICY "auth_insert" ON map_events FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "auth_read" ON ai_context_files FOR SELECT TO authenticated USING (true);
CREATE POLICY "auth_read" ON feed_cache FOR SELECT TO authenticated USING (true);
CREATE POLICY "auth_read" ON app_config FOR SELECT TO authenticated USING (true);
```

5. En Supabase → Authentication → Settings:
   - **Email confirmation**: activado
   - **Site URL**: `https://TU_USUARIO.pages.dev` (tu URL de Cloudflare Pages)

### 2. Crear el primer administrador

Después de que el primer usuario se registre desde la web:
1. Ve a Supabase → Table Editor → `profiles`
2. Busca el registro con tu email
3. Cambia `status` a `approved` y `role` a `admin`

### 3. GitHub

1. Abre **GitHub Desktop** → **File → New repository**
2. Nombre: `avizorcecon` (o el que quieras)
3. Local path: selecciona la carpeta donde está este proyecto
4. **Create repository**
5. **Publish repository** → marca **Private** (el acceso es restringido)

### 4. Cloudflare Pages

1. Ve a [pages.cloudflare.com](https://pages.cloudflare.com)
2. **Create a project** → **Connect to Git** → autorizar GitHub
3. Selecciona el repositorio `avizorcecon`
4. Build settings:
   - **Framework preset**: None
   - **Build command**: (vacío)
   - **Build output directory**: `/` (raíz)
5. **Save and Deploy**

Tu URL quedará como: `https://avizorcecon.pages.dev`

Cada vez que hagas **commit + push** desde GitHub Desktop, Cloudflare actualiza automáticamente en 1-2 minutos.

---

## Twitter/X Feed (opcional)

Para activar el feed en tiempo real:

1. Ve a [developer.twitter.com](https://developer.twitter.com) → **Create app**
2. Plan gratuito: 500.000 tweets/mes de lectura
3. Copia el **Bearer Token**
4. Crear una **Supabase Edge Function** (`supabase/functions/twitter-feed/index.ts`) que:
   - Se ejecute cada minuto (cron)
   - Llame a la API de X: `GET /2/users/:id/tweets` para @InfoRenfe y @InfoADIF
   - Busque `#Cercanías` con `GET /2/tweets/search/recent`
   - Guarde los tweets en `feed_cache`

---

## Asistente IA (opcional)

Para activar respuestas de IA real:

1. Crear Edge Function en Supabase (`supabase/functions/chat/index.ts`)
2. Configurar API key de OpenAI (o Anthropic Claude) como secreto en Supabase
3. La función ya recibe el `system_prompt` con contexto CECON incluido

---

## Estructura del proyecto

```
avizorcecon/
├── index.html          — Página de login y registro
├── app.html            — Aplicación principal
├── css/
│   ├── main.css        — Estilos generales (Renfe dark theme)
│   └── map.css         — Estilos del mapa Leaflet
├── js/
│   ├── config.js       — URL y clave Supabase ← CONFIGURAR
│   ├── auth.js         — Login, registro, sesión
│   └── app.js          — Módulos, admin panel
├── modules/
│   ├── map.js          — Mapa Leaflet, trenes, eventos
│   ├── incidents.js    — Informes de vigilantes
│   ├── operations.js   — Operativa del día
│   └── assistant.js    — Asistente IA
└── assets/             — Imágenes y recursos
```

---

## Tecnologías

- **Frontend**: HTML5 + CSS3 + JavaScript vanilla
- **Mapas**: Leaflet.js 1.9.4 + CARTO Dark Matter tiles (gratuito)
- **Infraestructura ADIF**: WFS API oficial (`ideadif.adif.es`)
- **Trenes en tiempo real**: API Renfe (`tiempo-real.renfe.com`)
- **Base de datos**: Supabase (PostgreSQL en la nube, gratis hasta 500MB)
- **Autenticación**: Supabase Auth (email + verificación)
- **Hosting**: Cloudflare Pages (siempre online, gratis, Zscaler-compatible)
- **Repositorio**: GitHub (privado)

---

*AvizorCECON — Uso restringido a personal autorizado del CECON*
