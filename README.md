# Arjé · Escritor de libros

Aplicación web en español que desarrolla un libro a partir del título y una tabla de contenidos de diez capítulos. Incluye subtítulo y descripción del libro, descripciones breves de los capítulos, prólogo y fuentes consultadas. El modelo determina la extensión y la cantidad de secciones de cada capítulo según su contenido, sin cuotas de palabras ni una estructura numérica fija. Sigue el Manual de estilo de Moris Polanco v1.5 integrado, con la opción de aplicar o desactivar sus pautas editoriales KDP.

El modelo predeterminado es **`openai/gpt-5.4-mini`**, mediante OpenRouter. El selector también incluye **DeepSeek V4.1 Flash 1017** (`deepseek/deepseek-v4.1-flash-1017`) y **Claude Sonnet 5.5 por lotes** (`anthropic/claude-sonnet-5.5:batch`), además de NVIDIA Nemotron 3.5 Super VL gratuito, GLM 5.3 Flash y un campo para otro modelo generativo. Se conserva el identificador elegido en el proyecto; no se cambia de modelo automáticamente.

## Desplegar en GitHub y Vercel

1. Descomprima el ZIP y suba su contenido a un repositorio de GitHub. `package.json`, `vercel.json` y las carpetas `api`, `server` y `public` deben quedar en la raíz del proyecto; subir solo el ZIP no despliega la aplicación.
2. En Vercel, seleccione **Add New → Project** e importe el repositorio.
3. Utilice esta configuración, incluida en `vercel.json`:

   | Ajuste | Valor |
   |---|---|
   | Framework Preset | Other |
   | Root Directory | Carpeta que contiene `package.json`, normalmente `./` |
   | Build Command | `npm run build` |
   | Output Directory | `public` |
   | Install Command | `npm ci` |
   | Node.js | 22.x |
   | Fluid Compute | Activado |

4. Pulse **Deploy**. Abra el sitio y seleccione **Conectar OpenRouter** para introducir y comprobar su clave. No necesita variables de entorno ni una clave dentro del repositorio.

La generación se divide en solicitudes independientes. Vercel permite hasta 300 segundos a la función de generación; la aplicación cancela cada solicitud a OpenRouter después de dos minutos. El navegador también aplica un límite de 130 segundos. El libro completo puede tardar más, porque cada sección tiene su propia petición. La función adicional `api/batch.js` tiene un máximo de 40 segundos y limita cada envío o consulta a 25 segundos: espera el procesamiento en OpenRouter mediante consultas independientes, sin mantener una función Vercel abierta.

## Ejecutar en un equipo

Requiere Node.js 22 y un navegador moderno. No utiliza dependencias externas de ejecución ni de compilación.

```sh
npm ci
npm run dev
```

Abra `http://localhost:3000`. Use `npm start` para ejecutar sin recarga automática. La interfaz necesita el servidor; no abra `public/index.html` como archivo independiente.

## Preparar el libro

1. Introduzca el título y los diez títulos de capítulo, uno por línea. Puede añadir subtítulo, autor y una descripción del libro que explique tema, enfoque, tesis o premisa.
2. En **Descripción breve de cada capítulo**, puede escribir qué desarrollará cada uno. Si deja una descripción vacía, se completará a partir de la memoria de continuidad cuando termine ese capítulo, sin una petición adicional. Las descripciones se muestran debajo del título en el lector y en Word, Markdown y texto; también se conservan en el proyecto JSON. Puede editarlas mientras la escritura esté en pausa.
3. Elija género, lector, variedad del español y tratamiento. Entre los géneros está **Reportaje periodístico**, con instrucciones para atribuir fuentes y distinguir hechos, testimonios e interpretaciones, sin inventar entrevistas ni declaraciones.
4. Consulte o edite el manual integrado, o importe uno en formato `.md` o `.txt`. El manual base está en `public/manual-estilo.md`.
5. Active o desactive **Aplicar lineamientos editoriales KDP para no ficción**. La casilla viene activada. Puede cambiarla en pausa; afectará a las operaciones posteriores.
6. Añada extractos y referencias en el campo de fuentes. Conecte OpenRouter y pulse **Escribir mi libro**.

Al iniciar la generación se fijan el título, el índice y los ajustes principales para mantener la coherencia. Las fuentes, las descripciones de capítulo y la casilla KDP pueden cambiarse en pausa. Cambiar las fuentes deja pendiente la preparación de la bibliografía. **Nuevo libro** abre otro proyecto; guarde antes una copia del actual.

## Extensión, secciones y continuidad

- Cada capítulo tiene **extensión libre según su contenido**. El modelo desarrolla lo que necesita la tesis, los hechos, los ejemplos y sus límites. Los capítulos pueden tener longitudes diferentes.
- **La IA decide cuántas secciones necesita cada capítulo**, sin una cantidad fija ni un máximo editorial. Antes de redactarlo prepara un esquema con los títulos y la aportación de sus secciones; cada capítulo puede tener una estructura y una extensión diferentes.
- El esquema se guarda con el capítulo. Se escribe una sección, se guarda, se revisa y se vuelve a guardar antes de solicitar la siguiente, hasta completar el esquema decidido por la IA. La revisión editorial puede desactivarse antes de iniciar el proyecto.
- Cada respuesta de redacción debe contener una sola sección con su subtítulo `###`. Una respuesta con varias secciones se rechaza y conserva el texto aceptado anteriormente.
- No se añaden secciones ni se alarga o recorta un capítulo para alcanzar una cifra. Después de redactar y revisar sus secciones se guarda la continuidad y se pasa al siguiente.
- El contador es informativo: no bloquea capítulos breves o extensos ni activa ciclos de ajuste. La revisión puede desarrollar ideas incompletas o condensar repeticiones por razones de contenido.
- **Pasar al siguiente capítulo** cancela la operación actual, conserva el borrador y continúa. El capítulo queda pendiente y puede recuperarse con **Retomar este capítulo**. No se cuenta como terminado.
- La instrucción de evitar a toda costa las repeticiones innecesarias se aplica a todos los géneros, con KDP activado o desactivado. El plan distribuye los argumentos, la redacción contrasta cada sección con lo ya escrito y la revisión, cuando está activa, depura también las ideas repetidas con otras palabras. El prólogo tiene un punto de entrada propio. Esta pauta utiliza las operaciones habituales, sin añadir ciclos de reescritura.
- Cada capítulo completo conserva una memoria para orientar los siguientes y evitar repeticiones. Los capítulos omitidos se identifican como pendientes, sin dar por demostradas sus conclusiones.

El contador usa secuencias de letras Unicode o cifras; los guiones y apóstrofos internos unen componentes. Los subtítulos internos cuentan; el título y la descripción breve de cada capítulo quedan fuera, al igual que los datos de portada y la bibliografía. `teórico-práctico` cuenta como una palabra; `50 %`, como una; `12 000`, como dos. Otros programas pueden contar de forma distinta.

## Prólogo y fuentes consultadas

Después de trabajar los capítulos se redacta un **prólogo de unas 800 palabras**, aceptando **750–850**. En las exportaciones aparece antes del capítulo 1. Tiene un máximo de tres intentos de ajuste y puede editarse en pausa.

La bibliografía se presenta como **Fuentes consultadas**, en el sistema Chicago de notas y bibliografía: orden alfabético, títulos de libros en cursiva y sangría francesa en Word. Se utilizan únicamente las referencias aportadas en el campo de fuentes. La aplicación no navega, no abre enlaces y no verifica que una fuente exista o se haya consultado. Los datos incompletos se señalan para completarlos; no se deben inventar citas, páginas, DOI ni fechas de consulta.

Si no se aportan fuentes, no se solicita al modelo una bibliografía ficticia: se conserva un aviso y la exportación queda identificada como borrador. Puede añadir referencias y continuar, o editar el apartado directamente con los datos comprobados.

El manuscrito **no tiene una extensión total predefinida**. La barra de avance refleja capítulos y apartados terminados; el contador muestra las palabras realmente escritas. Se conserva la extensión solicitada para el prólogo, de unas 800 palabras. La bibliografía y las descripciones no se suman al contador del manuscrito.

## Manual y opción KDP

El archivo `public/manual-estilo.md` incorpora íntegramente el **Manual de estilo de Moris Polanco v1.5** adjunto por el autor, conservando su contenido y su numeración. Las secciones 1–10 reúnen principios, voz, norma del español, ortotipografía, falsos cognados y disciplina de fuentes. La sección 11, **Edición y maquetación de libros de no ficción para KDP**, añade criterios para tapa blanda, tapa dura, ebook, preliminares, interiores, ficha de venta y comprobación final. Distingue los requisitos atribuidos a Amazon, las preferencias del autor y las normas del español.

Con KDP activado, el apartado 11 acompaña las solicitudes del ensayo, divulgación, libro práctico, texto académico y reportaje. Se mantienen las pautas editoriales previamente solicitadas: entrada directa en el problema, una tesis por capítulo, ejemplos, distinciones, objeciones y cierre conceptual. La extensión de los capítulos y secciones y la cantidad de secciones dependen de su contenido, sin cuotas de palabras ni intervalos fijos entre subtítulos. La novela conserva su tratamiento narrativo.

Con KDP desactivado se retira del mensaje el apartado 11 completo, incluidos sus subapartados 11.1–11.7. En proyectos con el manual anterior se retira su antigua sección KDP. El resto del manual permanece en el mensaje y el proyecto conserva siempre su documento original. Si un manual personalizado no incluye un apartado KDP, las pautas editoriales complementarias se añaden únicamente cuando la opción está activa.

El manual acompaña todas las operaciones editoriales, incluido el plan, la revisión y la memoria. Los proyectos que usaban el manual base v1.4 o la anterior variante v1.5 con KDP reciben el adjunto actualizado al abrirse; se conservan los capítulos, descripciones, prólogo, bibliografía y avance. Los manuales personalizados no se sustituyen.

Los criterios del manual sobre impresión, cubierta y ficha de venta sirven de referencia para preparar la edición. La aplicación entrega un manuscrito Word editable; no fabrica cubiertas ni ISBN, no genera un PDF o EPUB final, no comprueba páginas de Amazon ni ejecuta Kindle Previewer. Las fechas y fuentes documentales indicadas en el manual se conservan como parte del documento del autor; la aplicación no las presenta como comprobaciones realizadas por el modelo. Las pautas de producción no se insertan como prosa de los capítulos, y las referencias del manual no se incorporan a las fuentes consultadas del libro.

El lector muestra avisos de expresiones excluidas y datos pendientes. Con KDP activado añade observaciones sobre la legibilidad de los párrafos, sin advertencias por extensión de capítulos o distancia entre subtítulos. Los avisos son orientativos: la calidad conceptual y la fidelidad a las fuentes requieren revisión editorial.

## Guardar, pausar y exportar

- **Pausar** detiene la ejecución local. En modo directo cancela la solicitud en curso; en modo por lotes suspende la consulta y conserva el identificador, mientras el lote sigue en OpenRouter. **Reanudar** retoma desde la última sección aceptada o consulta el lote guardado; una respuesta cortada no se añade como completa.
- El avance se guarda en `localStorage`, en ese navegador y dominio. No hay sincronización entre equipos. Al cerrar se detiene la ejecución de nuevas etapas; los lotes ya enviados continúan procesándose en OpenRouter.
- **Guardar proyecto** descarga un JSON con configuración, manual, plan general, esquemas de secciones, capítulos, descripciones, prólogo, bibliografía, referencias de lotes pendientes y avance. **Abrir proyecto** permite retomarlo en otro equipo. La clave queda excluida.
- La aplicación avisa si no puede guardar en el navegador. Web Locks evita generaciones simultáneas en pestañas del mismo origen cuando el navegador lo admite.
- Puede leer y editar capítulos en pausa. Tras editar, reanude para actualizar la memoria; se conserva la extensión de la edición. Revise los capítulos posteriores si cambian sus antecedentes.
- Descargue el manuscrito en **Word (.docx), Markdown (.md) o texto (.txt)**. Word es un archivo OpenXML auténtico, con portada, índice, prólogo, descripciones, encabezados, saltos de página y bibliografía. Los subtítulos internos usan Heading 3.
- Las exportaciones incompletas o con fuentes pendientes se identifican como borradores, también en el nombre del archivo.

## OpenRouter y modelos

`openai/gpt-5.4-mini` utiliza `reasoning.effort: none` y no envía temperatura. DeepSeek V4.1 Flash 1017 usa el modo sin razonamiento, conservando el identificador exacto solicitado. Claude Sonnet 5.5 mantiene el razonamiento activado: se solicita esfuerzo bajo, se excluye del texto visible, se omite temperatura y se reserva presupuesto para razonamiento y respuesta. Nemotron Super VL usa su configuración propia para desactivar razonamiento. GLM 5.3 Flash mantiene el razonamiento activado, solicita esfuerzo bajo y reserva un mínimo de 8192 tokens para razonamiento y respuesta.

Si un proveedor rechaza expresamente un parámetro opcional con HTTP 400 antes de generar texto, se permite un solo reintento con los campos básicos, los mismos mensajes y el mismo modelo. No se reintentan automáticamente errores de saldo, contexto ni respuestas que ya empezaron a generarse. Los modelos de embeddings no sirven para redactar libros.

La conexión consulta el catálogo de modelos y comprueba la clave. La clave se conserva en memoria de la pestaña; no se escribe en proyectos, almacenamiento del navegador ni registros del servidor. Viaja desde el navegador al servidor del despliegue y desde allí al endpoint fijo de OpenRouter. Cada usuario aporta su propia clave.

El modelo predeterminado es de pago; los cargos corresponden a la cuenta de OpenRouter. La aplicación muestra los tokens y el coste comunicados por el proveedor, que pueden ser parciales si una operación se interrumpe. El número de solicitudes depende de las secciones que decida la IA: un plan general, un esquema por capítulo, una redacción por sección y otra revisión si está activada, diez memorias, un prólogo y, si corresponde, una bibliografía. No hay una cantidad fija de secciones ni de solicitudes. Los ajustes del prólogo y los reintentos solicitados por el usuario pueden añadir solicitudes; los capítulos no generan peticiones para cuadrar palabras. El manual también consume tokens de entrada.

Los modelos gratuitos están sujetos a cuotas y disponibilidad. La comprobación de conexión muestra la cuota gratuita restante cuando OpenRouter la comunica. Al agotarse, el avance se conserva para reanudar después.

## Claude Sonnet 5.5 por lotes

La variante `anthropic/claude-sonnet-5.5:batch` utiliza la API asíncrona de OpenRouter. Cada operación puede tardar hasta 24 horas; no ofrece transmisión de texto en directo. Como la redacción es sección por sección y cada revisión depende de la anterior, un libro requiere una secuencia de lotes, y su tiempo total puede ser considerable. DeepSeek y GPT-5.4 mini usan el flujo directo.

- El servidor envía una sola operación a `/api/v1/batches` con `endpoint: /v1/chat/completions` y el identificador base `anthropic/claude-sonnet-5.5`, tal como exige la API. El proyecto conserva la elección `:batch`; nunca se sustituye por una solicitud en directo.
- Antes de enviar se guarda una referencia local de la operación. Cuando se recibe el identificador de OpenRouter, se guarda en el proyecto y se consulta cada 30 segundos. Las consultas no se cuentan como nuevas generaciones.
- La consulta se pausa tras veinte intentos, aproximadamente diez minutos. Puede reanudar para consultar el mismo lote, cerrar la pestaña o pasar al siguiente capítulo. Las referencias también se incluyen al descargar el proyecto JSON. Si una versión anterior ya había enviado una sección, se recupera primero y el nuevo esquema decide solo lo que falta a partir de ese texto. Retomar un capítulo conserva su lote aunque se hayan generado descripciones de capítulos posteriores.
- Solo se incorpora el resultado que corresponde al identificador de operación esperado y confirma una respuesta completa. No se añaden razonamiento interno, respuestas cortadas ni resultados de otras operaciones. El uso comunicado se suma una sola vez. La referencia se retira después de aceptar y guardar el texto.
- Si se pierde la respuesta al enviar y no se conoce el ID, la aplicación no vuelve a enviar automáticamente. En **Lotes guardados**, vincule el identificador de OpenRouter que corresponda a la operación indicada. La respuesta se comprueba antes de incorporarla.
- Puede descartar una referencia para solicitar otra operación. Descartar, pausar, cerrar o pasar de capítulo no cancela el lote remoto ni sus posibles cargos. La API documentada no ofrece cancelación de lotes en curso. Consulte los lotes en OpenRouter y use la misma cuenta con la que los envió.
- Si el catálogo solo muestra el modelo base, la comprobación lo indica y no presenta su precio como tarifa de batch. La disponibilidad de esa modalidad se confirma al enviar; no se hace una generación de pago al pulsar **Comprobar**.

OpenRouter conserva solicitudes y resultados de lotes según sus condiciones de retención; la documentación consultada indica 30 días. La aplicación no elimina esos registros remotos. Referencia: [Batch API Quickstart](https://openrouter.ai/docs/batch-quickstart).

## Actualizar una instalación

Sustituya los archivos del repositorio por los del ZIP, espere el nuevo despliegue de Vercel y recargue la aplicación. Introduzca de nuevo la clave. Las versiones anteriores que conservaban Qwen, GLM o Nemotron como valor predeterminado pasan una sola vez a GPT-5.4 mini; las elecciones guardadas con esta versión se respetan.

Los proyectos antiguos sin prólogo, bibliografía o descripciones se abren con esos campos pendientes. Los capítulos antiguos conservan íntegros su texto, su memoria y su estado de finalización, cualquiera que sea su extensión. Un capítulo que estaba detenido en un ajuste pasa a guardar su continuidad sin recortarse ni ampliarse. Los capítulos aún sin redactar reciben un esquema libre. Para uno parcialmente escrito, el esquema conserva primero las secciones ya recibidas y decide solo el desarrollo pendiente, sin repetirlas ni volver a imponer la estructura anterior. Si había una sección ya recibida pendiente de revisión, se recupera antes de continuar. Las cuotas antiguas de palabras y de cantidad de secciones del plan quedan sustituidas por la política actual, sin reescribir capítulos ya aceptados.

## Comprobar el proyecto

```sh
npm run check
```

Comprueba la sintaxis y ejecuta pruebas de API, validación, SSE y NDJSON fragmentado, cancelación, tiempos de espera, compatibilidad de parámetros y errores sin secretos. También cubre libros con estructuras distintas por capítulo, más de cinco secciones, pausa sin repetir esquemas, recuperación de proyectos y lotes anteriores, un libro completo por lotes, recuperación de envíos y consultas, prevención de reenvíos inciertos, validación de resultados y referencias sin claves, libros completos con respuestas simuladas y capítulos de extensiones diferentes, ausencia de ajustes por palabras, pausa, salto y recuperación de capítulos, KDP opcional con ambos formatos del manual, actualización del manual base sin sustituir documentos personalizados, descripciones, importación de versiones anteriores, prólogo, bibliografía y exportación Word.

Se amplían los márgenes técnicos de transmisión, edición e importación para conservar capítulos largos y sus copias. Las solicitudes a la API mantienen un presupuesto de tokens y un tiempo de espera finitos; estos límites técnicos no son cuotas editoriales de palabras.

Las pruebas no usan claves reales ni realizan solicitudes de pago. Validan el funcionamiento con servicios simulados; la calidad del texto y la disponibilidad real dependen del modelo y de los materiales.

Documentación: [DeepSeek V4.1 Flash 1017](https://openrouter.ai/deepseek/deepseek-v4.1-flash-1017), [Claude Sonnet 5.5 por lotes](https://openrouter.ai/anthropic/claude-sonnet-5.5:batch), [GPT-5.4 mini en OpenRouter](https://openrouter.ai/openai/gpt-5.4-mini), [streaming](https://openrouter.ai/docs/api/reference/streaming), [límites](https://openrouter.ai/docs/api/reference/limits), [duración de funciones Vercel](https://vercel.com/docs/functions/configuring-functions/duration).
