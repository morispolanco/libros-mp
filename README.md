# Arjé · Escritor de libros

Aplicación web en español para desarrollar un libro a partir de un **título, un subtítulo, una descripción y una tabla de contenidos de diez capítulos**. El subtítulo y la descripción son opcionales; la descripción orienta el plan editorial y todos los capítulos. Cada capítulo se comprueba contra un objetivo exacto de **2500 palabras de cuerpo**, para un total de **25 000 palabras**. Incluye el **Manual de estilo de Moris Polanco v1.5**, que incorpora íntegra la nueva sección 6 de pautas editoriales para no ficción en KDP aportadas por el autor. Las secciones posteriores del manual mantienen su contenido y se renumeran.

El modelo predeterminado es **NVIDIA Nemotron 3.5 Super VL (gratuito)**, con el identificador de OpenRouter `nvidia/nemotron-3.5-super-vl:free`. También se incluye **GLM 5.3 Flash** (`z-ai/glm-5.3-flash`) como opción, además del campo para otro modelo generativo. La generación utiliza el modelo seleccionado.

Al abrir un proyecto anterior que conserve Qwen o GLM como modelo predeterminado, se actualiza una sola vez a Nemotron 3.5 Super VL gratuito. Se conserva todo el manuscrito. Las elecciones de modelo guardadas a partir de esta versión se respetan.

**Nemotron 3.5 Embed 8B** no se usa para redactar: es un modelo de vectores para búsquedas, no un generador de capítulos. La variante **Super VL** seleccionada sí devuelve texto.

## Desplegar desde GitHub en Vercel

1. Descomprima el ZIP en una carpeta.
2. Cree un repositorio de GitHub y suba **el contenido descomprimido**, incluyendo `api`, `server`, `public`, `package.json`, `package-lock.json` y `vercel.json`. `package.json` debe quedar en la raíz del repositorio. El ZIP por sí solo no despliega la aplicación.
3. En Vercel, abra **Add New → Project**, importe el repositorio y elija estos valores si no se detectan automáticamente:

   | Ajuste | Valor |
   |---|---|
   | Framework Preset | Other |
   | Root Directory | La carpeta que contiene `package.json` (normalmente `./`) |
   | Build Command | `npm run build` |
   | Output Directory | `public` |
   | Install Command | `npm ci` |
   | Node.js | 22.x |
   | Fluid Compute | Activado |

4. Pulse **Deploy**.
5. Abra el sitio, pulse **Conectar OpenRouter**, introduzca su clave y compruebe la conexión. No necesita configurar variables de entorno ni guardar la clave en GitHub o Vercel.

`vercel.json` configura las funciones: 300 segundos por operación de generación y 30 segundos para comprobar la conexión. Cada sección usa una solicitud independiente; el libro completo puede tardar más que esos límites porque no se genera dentro de una sola función.

## Ejecutar en un equipo

Requiere Node.js 22 y un navegador moderno. No hay dependencias externas de ejecución ni de compilación.

```sh
npm ci
npm run dev
```

Abra `http://localhost:3000`. Para ejecutar sin recarga automática:

```sh
npm start
```

No abra `public/index.html` directamente como un archivo: la aplicación necesita sus funciones de servidor.

## Escribir un libro

1. Introduzca el título, el **subtítulo del libro** si lo desea y los **diez títulos de capítulo, uno por línea**. El subtítulo se conserva con el proyecto y aparece en la portada, en Word, en Markdown y en texto. Los subtítulos internos de las secciones los propone el plan editorial; no los pegue como líneas adicionales del índice de capítulos.
2. Añada una descripción del tema, la idea central, el enfoque o la premisa narrativa. Se conserva al guardar y abrir el proyecto, y se envía al modelo durante el plan, la redacción y la revisión. También puede indicar autor, género, lector, variedad del español, tratamiento, fuentes y un primer párrafo propio. Los géneros incluyen **Reportaje periodístico**, con pautas para atribuir fuentes y distinguir hechos, testimonios, interpretaciones e hipótesis sin inventar entrevistas ni declaraciones.
3. Consulte el manual integrado. Puede editarlo o importar un archivo `.md` o `.txt` antes de empezar. El manual base ampliado está en `public/manual-estilo.md`.
4. Conecte OpenRouter y elija **NVIDIA Nemotron 3.5 Super VL (gratuito)**. La comprobación usa la clave actual, consulta el catálogo en vivo y muestra la cuota gratuita restante cuando el servicio la comunica. Si el modelo no aparece, la aplicación lo comunica y conserva la elección hasta que el usuario la cambie.
5. Pulse **Escribir mi libro**. Se preparará un plan editorial para los diez capítulos.
6. Cada capítulo se redacta **sección por sección**: se redacta la primera, se guarda, se revisa y se guarda antes de solicitar la siguiente. Se prevén **cuatro secciones de unas 625 palabras**, cada una con un subtítulo `###` informativo; el máximo absoluto es **cinco secciones internas**. Solo puede añadirse una quinta si falta desarrollo. Una respuesta que incluya varias secciones se rechaza sin perder las anteriores.
7. La aplicación cuenta el texto realmente recibido, incluidas las palabras de los subtítulos internos. Reescribe el final cuando sobra o falta extensión, conservando los subtítulos. Solo declara el capítulo completo si tiene exactamente 2500 palabras, como máximo cinco secciones y una memoria de continuidad.
8. En **Manuscrito** puede seleccionar un capítulo, leerlo o editarlo cuando la generación está detenida. Después de editar, reanude para ajustar la extensión y actualizar la memoria. Los capítulos posteriores ya escritos deben revisarse si la edición cambia sus antecedentes.
9. Descargue el libro en **Word (.docx), Markdown (.md) o texto (.txt)**. Los documentos incompletos se identifican como borradores. La exportación Word usa un archivo OpenXML auténtico con portada, índice de títulos, encabezados y saltos de página; no es un HTML renombrado.

La configuración de título, índice y manual queda fijada al iniciar el manuscrito para mantener su coherencia. **Nuevo libro** abre otro proyecto. Guarde antes una copia del actual.

## Pausar y recuperar

- **Pausar** cancela la operación en curso y conserva las secciones ya aceptadas. El proveedor podría cobrar los tokens que alcanzó a generar.
- **Reanudar** continúa desde la última sección terminada. Una respuesta cortada nunca se incorpora como si estuviera completa.
- El avance se guarda en `localStorage`, en ese navegador y en ese dominio. No se sincroniza entre equipos. La aplicación mantiene un proyecto activo por navegador y dominio.
- **Guardar proyecto** descarga un JSON con el manual, plan, borradores, revisiones, capítulos, memorias y contadores. **Abrir proyecto** permite retomarlo en otro navegador o equipo. La clave de API se excluye.
- Recargar o cerrar la pestaña detiene la generación. No hay un trabajo en segundo plano después de cerrar el navegador. Al volver, introduzca la clave de nuevo y reanude.
- Si el navegador bloquea el almacenamiento o se queda sin espacio, se muestra un aviso para descargar el proyecto.
- Web Locks impide dos generaciones simultáneas desde pestañas del mismo origen en navegadores compatibles.

## Qué significa «2500 palabras»

El contador es determinista y compartido por el cliente y el servidor: cada secuencia de letras Unicode o cifras cuenta como una palabra; los guiones y apóstrofos internos unen sus componentes. Los signos aislados no cuentan. Las palabras de los subtítulos internos se incluyen; el título del capítulo y los datos de portada (título del libro, subtítulo del libro y autor) se excluyen.

Ejemplos: `teórico-práctico` cuenta como una palabra; `50 %`, como una; `12 000`, como dos; `12,50`, como dos. Un procesador de textos puede aplicar convenciones distintas. El total exacto se refiere al contador de esta aplicación.

Los modelos no obedecen siempre una extensión exacta. Hay un máximo de **ocho intentos de ajuste por capítulo y por ejecución** para limitar el consumo. Si no se alcanza la cifra, la aplicación conserva el mejor texto, informa de su extensión real y se detiene. Se puede editar o volver a reanudar. Nunca recorta frases ni añade palabras mecánicamente para fingir un resultado terminado.

## Estilo, continuidad y fuentes

El manual completo se envía en el mensaje de sistema de **todas** las operaciones: plan, borrador, revisión, ajuste y memoria. En no ficción se añaden las pautas KDP también cuando se trabaja con un manual personalizado anterior que todavía no las incluya. La sección de decisiones pendientes del manual se conserva y se identifica como pendiente. La extensión orientativa de las frases no se impone como una cuota mecánica.

El capítulo siguiente recibe el plan y las memorias de los anteriores para mantener términos, argumentos, ejemplos, cronología y asuntos abiertos. Es una ayuda a la coherencia, no una garantía de ausencia de contradicciones.

Hay avisos locales para varias expresiones excluidas por el manual, para marcas `[verificar fuente]`, para capítulos de más de cinco secciones y, en no ficción, para párrafos mayores de 140 palabras, párrafos fuera del intervalo orientativo de 60 a 110 y subtítulos separados por tramos que no cumplen el intervalo de 500 a 650. Estos avisos ayudan a la revisión: la precisión conceptual, la calidad de ejemplos y objeciones y el cumplimiento editorial de fondo requieren lectura humana. La aplicación no navega ni abre enlaces para comprobar bibliografía. Las fuentes deben aportarse como extractos o datos con su referencia. Se instruye al modelo para que no invente citas, páginas, enlaces, estadísticas o experiencias personales. **La revisión de fondo y de fuentes sigue siendo necesaria antes de publicar.**

### Pautas de no ficción y formato de las secciones

La nueva sección 6 del manual incorpora las seis pautas recibidas: entrada directa en el problema y delimitación de alcance en el capítulo 1; párrafos equilibrados; subtítulos informativos; una tesis por capítulo sin repeticiones; distinción conceptual, ejemplo y objeción; y cierre conceptual que prepara el capítulo siguiente. Se aplican al ensayo, la divulgación, el libro práctico, el texto académico y el reportaje periodístico. La novela conserva su tratamiento narrativo.

El plan propone los nombres y la función de las cuatro secciones. Cada petición de redacción devuelve una sola sección con un único subtítulo `###`. La aplicación convierte esos subtítulos en elementos `h3` del lector y en estilos **Heading 3** de Word. Markdown conserva `###`; la descarga de texto presenta el subtítulo sin las marcas. No se añaden palabras mecánicamente para alcanzar la extensión.

Los proyectos anteriores que usen el manual base v1.4 reciben la versión v1.5 al abrirse; se conservan los capítulos ya escritos. Los manuales personalizados conservan su texto y reciben las pautas complementarias durante la generación. Las nuevas pautas se aplican a las operaciones que se ejecuten después de actualizar; el texto ya aceptado puede revisarse con el editor y los avisos. Un capítulo editado con seis secciones necesita corregirse antes de que pueda marcarse como completo.

## Claves y costes

- La clave se conserva en una variable de la pestaña. No se escribe en `localStorage`, cookies, proyectos exportados ni archivos del servidor.
- Viaja por HTTPS desde el navegador a la función de Vercel y desde ella a la API fija de OpenRouter. El propietario del despliegue controla ese servidor; use su propio despliegue o uno de confianza.
- El código no registra claves, prompts ni manuscritos. Los errores del proveedor se clasifican por contexto, tokens, mensajes y parámetros rechazados; se muestran diagnósticos sin reproducir el error crudo, que podría contener datos privados.
- Cada usuario aporta su clave. No hay una clave compartida del propietario ni variables de entorno obligatorias.
- La variante `:free` seleccionada tiene tarifa de tokens cero, pero está sujeta a disponibilidad y cuotas. Con modelos de pago, los costes se cargan a OpenRouter. La pantalla acumula el coste comunicado por el proveedor y los tokens recibidos. La cifra puede ser parcial si una solicitud se corta o el proveedor omite el coste; no es una factura ni un presupuesto.
- Un libro con revisión activada necesita al menos 91 solicitudes: un plan, 40 secciones de redacción, 40 revisiones y 10 memorias. Los ajustes y ampliaciones añaden solicitudes. El manual completo forma parte de cada entrada y también consume tokens.
- Las cuotas de los modelos gratuitos dependen de la cuenta de OpenRouter y pueden impedir terminar el libro en un solo día. La aplicación muestra el saldo de solicitudes gratuitas comunicado al comprobar la conexión y conserva el progreso al agotarse la cuota. Reanude cuando se restablezca. Véanse los [límites oficiales](https://openrouter.ai/docs/api/reference/limits).
- La modalidad gratuita de NVIDIA tiene sus propias condiciones de uso y tratamiento de las solicitudes, accesibles desde el diálogo de conexión y la [página del modelo](https://openrouter.ai/nvidia/nemotron-3.5-super-vl:free).

## Compatibilidad de modelos y actualización del despliegue

Nemotron 3.5 Super VL admite desactivar el razonamiento. Esta aplicación usa ese ajuste para dedicar la salida a la redacción. Es una configuración específica del modelo, no una regla que se aplique indiscriminadamente a otros modelos.

GLM 5.3 Flash mantiene el razonamiento activado. Cuando se elige GLM, esta versión solicita esfuerzo bajo, excluye ese contenido de la respuesta visible y reserva un mínimo de 8192 tokens de salida para cubrir razonamiento y texto final. El objetivo de palabras del manuscrito no cambia. Para GLM no se envía `reasoning.enabled: false`.

Cuando un proveedor rechaza expresamente un parámetro opcional con HTTP 400, se hace como máximo un reintento con los mismos mensajes y el mismo modelo, usando solo los campos básicos. No se reintentan automáticamente errores de saldo, contexto o respuestas que ya hayan empezado a generar texto.

Para actualizar un sitio ya desplegado, sustituya los archivos del repositorio por los del ZIP y permita que Vercel despliegue el nuevo commit. Después recargue la aplicación e introduzca de nuevo la clave. Los proyectos anteriores siguen siendo compatibles; si no tenían descripción, ese campo se abre vacío.

Referencia técnica: [razonamiento de GLM 5.3 Flash](https://docs.nvidia.com/nim/vision-language-models/latest/get-started/advanced/get-started-glm-5-3-flash.html#control-reasoning-effort).

## Comprobaciones

```sh
npm run check
```

Verifica la sintaxis y ejecuta pruebas con el runner incluido en Node. Las pruebas cubren:

- API HTTP, autenticación, origen, validación y errores sin revelar la clave.
- SSE y NDJSON con paquetes fragmentados, Unicode, errores intermedios y respuestas incompletas.
- Un libro entero de diez capítulos y 25 000 palabras con respuestas simuladas.
- Corrección de extensión, límite de intentos, pausa y reanudación sin duplicar capítulos.
- Recuperación de un fallo al crear la memoria sin regenerar el capítulo.
- Compatibilidad con el razonamiento obligatorio de GLM, reserva de tokens, reintento acotado por parámetros y diagnósticos sin secretos.
- Conservación del subtítulo y de la descripción, género de reportaje y transmisión de esos datos a todas las operaciones editoriales.
- Redacción y revisión alternadas por sección, rechazo de respuestas con varias secciones y máximo de cinco secciones por capítulo.
- Pautas KDP, actualización del manual base, subtítulos reales en Word y conservación de la estructura durante el ajuste de palabras.
- Importación de proyectos, exclusión de secretos y exportación OpenXML.

No se incluye una clave real ni se realizan llamadas de pago en las pruebas. La calidad de la prosa y la respuesta real del modelo dependen del servicio y de los materiales proporcionados.

## Estructura

```text
api/                  Funciones Node para Vercel
server/               Validación, prompts y conexión con OpenRouter
public/               Interfaz estática y manual ampliado
public/js/domain.mjs  Contador y formato del proyecto
public/js/engine.mjs  Flujo recuperable de generación
public/js/exports.mjs Exportaciones y contenedor DOCX
scripts/              Comprobación de archivos para el despliegue
tests/                Pruebas con servicios simulados
server.mjs            Servidor local equivalente
vercel.json           Configuración de despliegue y cabeceras
```

Documentación de referencia: [OpenRouter: Nemotron Super VL gratuito](https://openrouter.ai/nvidia/nemotron-3.5-super-vl:free), [GLM 5.3 Flash](https://openrouter.ai/z-ai/glm-5.3-flash), [streaming](https://openrouter.ai/docs/api/reference/streaming), [clave actual](https://openrouter.ai/docs/api/api-reference/api-keys/get-current-key), [duración de funciones Vercel](https://vercel.com/docs/functions/configuring-functions/duration).
