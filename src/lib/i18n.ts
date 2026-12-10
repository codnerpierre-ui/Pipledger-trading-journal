/**
 * Interface translations. The English text is the key, so anything not listed
 * yet simply stays in English. Keep finance terms traders use in English
 * (CPI, NFP, PMI, pips, lot) as they are in French and Spanish trading too.
 */

export const LANGS = [
  { code: "en", label: "English" },
  { code: "fr", label: "Français" },
  { code: "es", label: "Español" },
] as const;
export type Lang = (typeof LANGS)[number]["code"];

type Dict = Record<string, string>;

const fr: Dict = {
  // Navigation and preferences
  Dashboard: "Tableau de bord", Trades: "Trades", Stats: "Statistiques", News: "Actualités", Calendar: "Calendrier", Markets: "Marchés", Accounts: "Comptes",
  Pricing: "Tarifs", "Sign in": "Se connecter", "+ Log trade": "+ Ajouter un trade", "Profile and settings": "Profil et paramètres",
  Preferences: "Préférences", Theme: "Thème", Dark: "Sombre", Light: "Clair", Language: "Langue", "Appearance & language": "Apparence et langue",
  "Choose how PipLedger looks and which language it uses on this device.": "Choisissez l'apparence de PipLedger et sa langue sur cet appareil.",
  // Market tabs
  "Strength & correlation": "Force et corrélation", Macro: "Macro", Seasonality: "Saisonnalité", "Retail sentiment": "Sentiment retail", "Fed watch": "Fed watch",
  // Page headers
  "Edit trade": "Modifier le trade", "Log a trade": "Ajouter un trade", "Profile & settings": "Profil et paramètres", "Welcome to PipLedger": "Bienvenue sur PipLedger",
  "Trade with evidence": "Tradez avec des preuves", "Fed rate probabilities": "Probabilités de taux de la Fed", "News & research": "Actualités et recherche",
  "Economic calendar": "Calendrier économique", "Macro by currency": "Macro par devise", "Currency strength & correlation": "Force des devises et corrélation",
  "Your profile, preferences and plan.": "Votre profil, vos préférences et votre abonnement.",
  "How each pair has behaved through the calendar year, since 1999. Drag across the chart to test any window.": "Comportement de chaque paire au fil de l'année depuis 1999. Glissez sur le graphique pour tester une période.",
  "Rates, inflation, jobs and growth for each major currency, with the next releases to watch.": "Taux, inflation, emploi et croissance pour chaque devise majeure, avec les prochaines publications à suivre.",
  "Which currencies are leading, which are lagging, and which pairs move together.": "Quelles devises mènent, lesquelles traînent, et quelles paires évoluent ensemble.",
  "What the market expects the Federal Reserve to do at each FOMC meeting.": "Ce que le marché attend de la Réserve fédérale à chaque réunion du FOMC.",
  "Breaking forex news, central bank releases and bank research in one feed.": "Actualités forex, banques centrales et recherche bancaire dans un seul flux.",
  "Are retail traders mostly buying or selling? Most of them lose, so a crowded side is a contrarian clue.": "Les traders particuliers achètent-ils ou vendent-ils ? La plupart perdent : un côté encombré est un signal à contre-courant.",
  "Set starting balances, profit targets and drawdown limits. They power the Account lens on your dashboard.": "Définissez soldes de départ, objectifs et limites de drawdown. Ils alimentent la vue Compte du tableau de bord.",
  "High-impact news for the currencies you trade. Set your currencies in Settings.": "Annonces à fort impact pour vos devises. Choisissez vos devises dans les paramètres.",
  "Loading…": "Chargement…",
  // Dashboard cards
  "Account lens": "Vue compte", "Selected lens": "Vue sélectionnée", "Account moves": "Mouvements du compte", "Tilt meter": "Jauge de tilt", "Revenge trades": "Trades de revanche",
  "Time between trades": "Temps entre les trades", "Trading pulse": "Pouls du trading", "Behavioral metrics": "Indicateurs comportementaux", "Trade quality": "Qualité des trades",
  "Strategy grades": "Notes des stratégies", "Setup distribution": "Répartition des setups", "Edge score": "Score d'avantage", Instruments: "Instruments", Setups: "Setups",
  "Trading consistency map": "Carte de régularité", "Win/loss streaks": "Séries gagnantes/perdantes", "Trading heatmap": "Carte de chaleur", "Commission tracker": "Suivi des commissions",
  "Best time to trade": "Meilleur moment pour trader", Days: "Jours", "Monthly returns": "Rendements mensuels",
  // Fundamentals cards
  "Bank research": "Recherche bancaire", "Central bank watch": "Banques centrales", "Market news": "Actualités du marché", "Live squawk": "Flash en direct", "Market sessions": "Sessions de marché",
  "Major economies at a glance": "Grandes économies en un coup d'œil", "Major pairs": "Paires majeures", "Multi-timeframe strength": "Force multi-unités de temps",
  "Currency strength": "Force des devises", "Currency index": "Indice des devises", "Pair correlation": "Corrélation des paires", Correlation: "Corrélation",
  "Crowd most long": "Foule la plus acheteuse", "Crowd most short": "Foule la plus vendeuse", "How to read it": "Comment le lire", "Positioning by pair": "Positionnement par paire",
  "Retail most long": "Retail le plus acheteur", "Retail most short": "Retail le plus vendeur", "Retail positioning": "Positionnement retail",
  "How odds have moved": "Évolution des probabilités", "Meeting path": "Trajectoire par réunion", "Target rate probabilities": "Probabilités du taux cible",
  "Upcoming seasonal patterns": "Tendances saisonnières à venir", Pattern: "Tendance", "Selected pattern": "Tendance sélectionnée",
  "Live intraday sentiment": "Sentiment intrajournalier en direct", "Next releases": "Prochaines publications", Screenshots: "Captures d'écran",
  // Common controls
  Today: "Aujourd'hui", Tomorrow: "Demain", "This week": "Cette semaine", "Next week": "Semaine prochaine", All: "Tout", "Live news": "En direct", "Central banks": "Banques centrales",
  Research: "Recherche", "Small traders": "Petits traders", Speculators: "Spéculateurs", "Majors & gold": "Majeures et or", "My currencies": "Mes devises", "Most crowded": "Plus encombrées",
  Now: "Maintenant", History: "Historique", Expand: "Agrandir", Close: "Fermer", "Show all": "Tout afficher", Save: "Enregistrer", Cancel: "Annuler",
  // Trade form and list
  Pair: "Paire", Direction: "Direction", "Long (buy)": "Long (achat)", "Short (sell)": "Short (vente)", "Lot size": "Taille du lot", Entry: "Entrée", "Stop loss": "Stop loss",
  "Take profit": "Take profit", Exit: "Sortie", Opened: "Ouvert", Closed: "Fermé", "Fees ($)": "Frais ($)", Setup: "Setup", Tags: "Étiquettes", Account: "Compte", Notes: "Notes",
  "Save trade": "Enregistrer le trade", "Save changes": "Enregistrer les modifications", "Saving…": "Enregistrement…", "Add screenshot": "Ajouter une capture",
  "Before entry": "Avant l'entrée", "After exit": "Après la sortie", "Higher timeframe": "Unité de temps supérieure", Other: "Autre", Charts: "Graphiques", Rules: "Règles", Side: "Sens", Lots: "Lots",
  "Seasonal trend": "Tendance saisonnière", "Window verdict": "Verdict de la période", "Weekday edge": "Avantage par jour", "Month rhythm": "Rythme mensuel",
  "Risk profile": "Profil de risque", "Year by year": "Année par année",
  // Performance compare
  Performance: "Performance", "Performance compare": "Comparateur de performance", "Forex, indices, yields, commodities and crypto on one chart, all starting from zero.": "Forex, indices, taux, matières premières et crypto sur un seul graphique, tous partant de zéro.",
  "Forex majors": "Forex majeures", "US yields": "Taux US", Commodities: "Matières premières", "US indices": "Indices US", "World indices": "Indices mondiaux",
  "Risk mood": "Appétit pour le risque", Crypto: "Crypto", Custom: "Personnalisé", "Custom comparison": "Comparaison personnalisée", Leaderboard: "Classement", Range: "Période",
  "Add market": "Ajouter un marché", Spread: "Écart", "Add spread": "Ajouter l'écart", "Nothing to show. Add a market or unhide one.": "Rien à afficher. Ajoutez un marché ou réaffichez-en un.",
  "No data right now for": "Pas de données pour le moment pour",
  // Backtesting replay
  "Avg R": "R moyen", "Backtesting replay": "Backtest en replay", "Balance": "Solde", "Best": "Meilleur", "Break-even": "Seuil de rentabilité",
  "Buy": "Acheter", "Continue": "Continuer", "Day": "Jour", "Delete": "Supprimer", "Delete this session?": "Supprimer cette session ?",
  "End of available data": "Fin des données disponibles", "Equity": "Équité", "Equity curve": "Courbe d'équité",
  "Go back to any date, reveal the market one candle at a time and trade it as if it were live.": "Revenez à n'importe quelle date, révélez le marché une bougie à la fois et tradez-le comme en direct.",
  "London breakout": "Cassure de Londres", "Manual": "Manuel", "Market": "Marché", "Max drawdown": "Drawdown max", "Name": "Nom", "Net": "Net",
  "New replay session": "Nouvelle session de replay",
  "No candles for this date. Try a later start date.": "Aucune bougie pour cette date. Essayez une date de début plus récente.",
  "No sessions yet. Start one on the left: pick a market, a timeframe and a date in the past.": "Aucune session pour le moment. Commencez-en une : choisissez un marché, une unité de temps et une date passée.",
  "No trades yet. Read the chart, then Buy or Sell from the ticket.": "Aucun trade pour l'instant. Lisez le graphique, puis Achetez ou Vendez depuis le ticket.",
  "Not saved — check your connection": "Non enregistré — vérifiez votre connexion", "Open positions": "Positions ouvertes",
  "Order ticket": "Ticket d'ordre", "Pause": "Pause", "Pips": "Pips", "Play": "Lecture", "Profit factor": "Profit factor", "Replay at": "Replay au",
  "Replay candlestick chart": "Graphique en chandeliers du replay", "Result": "Résultat", "Risk": "Risque", "Risk per trade": "Risque par trade",
  "Risking": "Risque", "Saved": "Enregistré", "Sell": "Vendre", "Session stats": "Stats de la session", "Sessions": "Sessions", "Speed": "Vitesse",
  "Start": "Début", "Start date": "Date de début", "Start replay": "Lancer le replay", "Starting balance": "Solde de départ",
  "Starting…": "Démarrage…", "Stop": "Stop", "Target": "Objectif", "Timeframe": "Unité de temps",
  "Tip: Space plays or pauses, → reveals the next candle (Shift+→ for 10).": "Astuce : Espace lance ou met en pause, → révèle la bougie suivante (Maj+→ pour 10).",
  "Total R": "R total", "Win rate": "Taux de réussite", "Worst": "Pire", "Your sessions": "Vos sessions", "Zoom": "Zoom", "bar": "bougie",
  "day": "jour", "history from": "historique depuis", "of the replay": "du replay", "open": "ouvert", "optional": "facultatif", "pips": "pips",
  "Backtest": "Backtest", "Indices": "Indices", "Forex": "Forex",
  "just now": "à l'instant", "Market closed": "Marché fermé",
  Auto: "Auto",
  // Replay chart tools
  "Drawing tools": "Outils de dessin", "Move / pan": "Déplacer", "Trend line": "Ligne de tendance", "Ray": "Demi-droite", "Horizontal line": "Ligne horizontale", "Vertical line": "Ligne verticale", "Rectangle": "Rectangle", "Fibonacci retracement": "Retracement de Fibonacci", "Delete drawing": "Supprimer le dessin", "Clear all drawings": "Effacer tous les dessins", "Tap again to clear all drawings": "Touchez encore pour tout effacer", "Tap the second point": "Touchez le deuxième point", "Tap or drag on the chart to draw": "Touchez ou glissez sur le graphique pour dessiner", "Tap on the chart to place the line": "Touchez le graphique pour placer la ligne", "Zoom out": "Dézoomer", "Zoom in": "Zoomer", "Go to the latest candle": "Aller à la dernière bougie",
  // Exit reason
  "How did the trade close?": "Comment le trade s'est-il clôturé ?",
  "Still open": "Encore ouvert",
  "Take profit hit": "Take profit touché",
  "Stop loss hit": "Stop loss touché",
  "Closed manually": "Fermé manuellement",
  "Pick TP, SL or break-even and the exit price is filled in for you. Left on “Still open” with an exit price, we work it out from the prices.": "Choisissez TP, SL ou seuil de rentabilité et le prix de sortie est rempli pour vous. Laissé sur « Encore ouvert » avec un prix de sortie, nous le déduisons des prix.",
  "How your trades closed": "Comment vos trades se sont clôturés",
};

const es: Dict = {
  Dashboard: "Panel", Trades: "Operaciones", Stats: "Estadísticas", News: "Noticias", Calendar: "Calendario", Markets: "Mercados", Accounts: "Cuentas",
  Pricing: "Precios", "Sign in": "Iniciar sesión", "+ Log trade": "+ Registrar operación", "Profile and settings": "Perfil y ajustes",
  Preferences: "Preferencias", Theme: "Tema", Dark: "Oscuro", Light: "Claro", Language: "Idioma", "Appearance & language": "Apariencia e idioma",
  "Choose how PipLedger looks and which language it uses on this device.": "Elige el aspecto de PipLedger y su idioma en este dispositivo.",
  "Strength & correlation": "Fuerza y correlación", Macro: "Macro", Seasonality: "Estacionalidad", "Retail sentiment": "Sentimiento minorista", "Fed watch": "Fed watch",
  "Edit trade": "Editar operación", "Log a trade": "Registrar operación", "Profile & settings": "Perfil y ajustes", "Welcome to PipLedger": "Bienvenido a PipLedger",
  "Trade with evidence": "Opera con evidencia", "Fed rate probabilities": "Probabilidades de tasa de la Fed", "News & research": "Noticias e investigación",
  "Economic calendar": "Calendario económico", "Macro by currency": "Macro por divisa", "Currency strength & correlation": "Fuerza de divisas y correlación",
  "Your profile, preferences and plan.": "Tu perfil, preferencias y plan.",
  "How each pair has behaved through the calendar year, since 1999. Drag across the chart to test any window.": "Cómo se ha comportado cada par a lo largo del año desde 1999. Arrastra sobre el gráfico para probar un período.",
  "Rates, inflation, jobs and growth for each major currency, with the next releases to watch.": "Tasas, inflación, empleo y crecimiento de cada divisa principal, con los próximos datos a vigilar.",
  "Which currencies are leading, which are lagging, and which pairs move together.": "Qué divisas lideran, cuáles se rezagan y qué pares se mueven juntos.",
  "What the market expects the Federal Reserve to do at each FOMC meeting.": "Lo que el mercado espera de la Reserva Federal en cada reunión del FOMC.",
  "Breaking forex news, central bank releases and bank research in one feed.": "Noticias forex, bancos centrales e investigación bancaria en un solo feed.",
  "Are retail traders mostly buying or selling? Most of them lose, so a crowded side is a contrarian clue.": "¿Los traders minoristas compran o venden? La mayoría pierde, así que un lado saturado es una pista contraria.",
  "Set starting balances, profit targets and drawdown limits. They power the Account lens on your dashboard.": "Define saldos iniciales, objetivos y límites de drawdown. Alimentan la vista de cuenta del panel.",
  "High-impact news for the currencies you trade. Set your currencies in Settings.": "Noticias de alto impacto para tus divisas. Elige tus divisas en Ajustes.",
  "Loading…": "Cargando…",
  "Account lens": "Vista de cuenta", "Selected lens": "Vista seleccionada", "Account moves": "Movimientos de la cuenta", "Tilt meter": "Medidor de tilt", "Revenge trades": "Operaciones de venganza",
  "Time between trades": "Tiempo entre operaciones", "Trading pulse": "Pulso de trading", "Behavioral metrics": "Métricas de comportamiento", "Trade quality": "Calidad de operaciones",
  "Strategy grades": "Notas de estrategias", "Setup distribution": "Distribución de setups", "Edge score": "Puntuación de ventaja", Instruments: "Instrumentos", Setups: "Setups",
  "Trading consistency map": "Mapa de constancia", "Win/loss streaks": "Rachas de ganancias/pérdidas", "Trading heatmap": "Mapa de calor", "Commission tracker": "Seguimiento de comisiones",
  "Best time to trade": "Mejor momento para operar", Days: "Días", "Monthly returns": "Rendimientos mensuales",
  "Bank research": "Investigación bancaria", "Central bank watch": "Bancos centrales", "Market news": "Noticias del mercado", "Live squawk": "Squawk en vivo", "Market sessions": "Sesiones de mercado",
  "Major economies at a glance": "Grandes economías de un vistazo", "Major pairs": "Pares principales", "Multi-timeframe strength": "Fuerza multitemporal",
  "Currency strength": "Fuerza de divisas", "Currency index": "Índice de divisas", "Pair correlation": "Correlación de pares", Correlation: "Correlación",
  "Crowd most long": "Multitud más compradora", "Crowd most short": "Multitud más vendedora", "How to read it": "Cómo leerlo", "Positioning by pair": "Posicionamiento por par",
  "Retail most long": "Minoristas más compradores", "Retail most short": "Minoristas más vendedores", "Retail positioning": "Posicionamiento minorista",
  "How odds have moved": "Cómo han cambiado las probabilidades", "Meeting path": "Trayectoria por reunión", "Target rate probabilities": "Probabilidades de la tasa objetivo",
  "Upcoming seasonal patterns": "Patrones estacionales próximos", Pattern: "Patrón", "Selected pattern": "Patrón seleccionado",
  "Live intraday sentiment": "Sentimiento intradía en vivo", "Next releases": "Próximas publicaciones", Screenshots: "Capturas de pantalla",
  Today: "Hoy", Tomorrow: "Mañana", "This week": "Esta semana", "Next week": "Próxima semana", All: "Todo", "Live news": "En vivo", "Central banks": "Bancos centrales",
  Research: "Investigación", "Small traders": "Pequeños traders", Speculators: "Especuladores", "Majors & gold": "Principales y oro", "My currencies": "Mis divisas", "Most crowded": "Más saturados",
  Now: "Ahora", History: "Historial", Expand: "Ampliar", Close: "Cerrar", "Show all": "Mostrar todo", Save: "Guardar", Cancel: "Cancelar",
  Pair: "Par", Direction: "Dirección", "Long (buy)": "Largo (compra)", "Short (sell)": "Corto (venta)", "Lot size": "Tamaño del lote", Entry: "Entrada", "Stop loss": "Stop loss",
  "Take profit": "Take profit", Exit: "Salida", Opened: "Abierta", Closed: "Cerrada", "Fees ($)": "Comisiones ($)", Setup: "Setup", Tags: "Etiquetas", Account: "Cuenta", Notes: "Notas",
  "Save trade": "Guardar operación", "Save changes": "Guardar cambios", "Saving…": "Guardando…", "Add screenshot": "Añadir captura",
  "Before entry": "Antes de la entrada", "After exit": "Después de la salida", "Higher timeframe": "Temporalidad mayor", Other: "Otro", Charts: "Gráficos", Rules: "Reglas", Side: "Lado", Lots: "Lotes",
  "Seasonal trend": "Tendencia estacional", "Window verdict": "Veredicto del período", "Weekday edge": "Ventaja por día", "Month rhythm": "Ritmo mensual",
  "Risk profile": "Perfil de riesgo", "Year by year": "Año por año",
  // Performance compare
  Performance: "Rendimiento", "Performance compare": "Comparador de rendimiento", "Forex, indices, yields, commodities and crypto on one chart, all starting from zero.": "Forex, índices, rendimientos, materias primas y cripto en un solo gráfico, todos desde cero.",
  "Forex majors": "Forex principales", "US yields": "Rendimientos EE. UU.", Commodities: "Materias primas", "US indices": "Índices EE. UU.", "World indices": "Índices mundiales",
  "Risk mood": "Apetito de riesgo", Crypto: "Cripto", Custom: "Personalizado", "Custom comparison": "Comparación personalizada", Leaderboard: "Clasificación", Range: "Rango",
  "Add market": "Añadir mercado", Spread: "Diferencial", "Add spread": "Añadir diferencial", "Nothing to show. Add a market or unhide one.": "Nada que mostrar. Añade un mercado o muestra uno oculto.",
  "No data right now for": "Sin datos por ahora para",
  // Backtesting replay
  "Avg R": "R medio", "Backtesting replay": "Backtesting en replay", "Balance": "Saldo", "Best": "Mejor", "Break-even": "Punto de equilibrio",
  "Buy": "Comprar", "Continue": "Continuar", "Day": "Día", "Delete": "Eliminar", "Delete this session?": "¿Eliminar esta sesión?",
  "End of available data": "Fin de los datos disponibles", "Equity": "Equity", "Equity curve": "Curva de equity",
  "Go back to any date, reveal the market one candle at a time and trade it as if it were live.": "Vuelve a cualquier fecha, revela el mercado vela a vela y opéralo como si fuera en vivo.",
  "London breakout": "Ruptura de Londres", "Manual": "Manual", "Market": "Mercado", "Max drawdown": "Drawdown máx.", "Name": "Nombre", "Net": "Neto",
  "New replay session": "Nueva sesión de replay",
  "No candles for this date. Try a later start date.": "No hay velas para esta fecha. Prueba una fecha de inicio posterior.",
  "No sessions yet. Start one on the left: pick a market, a timeframe and a date in the past.": "Aún no hay sesiones. Empieza una: elige un mercado, una temporalidad y una fecha pasada.",
  "No trades yet. Read the chart, then Buy or Sell from the ticket.": "Aún no hay operaciones. Lee el gráfico y luego Compra o Vende desde el ticket.",
  "Not saved — check your connection": "No guardado — revisa tu conexión", "Open positions": "Posiciones abiertas", "Order ticket": "Ticket de orden",
  "Pause": "Pausa", "Pips": "Pips", "Play": "Reproducir", "Profit factor": "Profit factor", "Replay at": "Replay en",
  "Replay candlestick chart": "Gráfico de velas del replay", "Result": "Resultado", "Risk": "Riesgo", "Risk per trade": "Riesgo por operación",
  "Risking": "Arriesgando", "Saved": "Guardado", "Sell": "Vender", "Session stats": "Estadísticas de la sesión", "Sessions": "Sesiones",
  "Speed": "Velocidad", "Start": "Inicio", "Start date": "Fecha de inicio", "Start replay": "Iniciar replay", "Starting balance": "Saldo inicial",
  "Starting…": "Iniciando…", "Stop": "Stop", "Target": "Objetivo", "Timeframe": "Temporalidad",
  "Tip: Space plays or pauses, → reveals the next candle (Shift+→ for 10).": "Consejo: Espacio reproduce o pausa, → revela la siguiente vela (Mayús+→ para 10).",
  "Total R": "R total", "Win rate": "Tasa de acierto", "Worst": "Peor", "Your sessions": "Tus sesiones", "Zoom": "Zoom", "bar": "vela", "day": "día",
  "history from": "historial desde", "of the replay": "del replay", "open": "abierta", "optional": "opcional", "pips": "pips", "Backtest": "Backtest",
  "Indices": "Índices", "Forex": "Forex",
  "just now": "ahora mismo", "Market closed": "Mercado cerrado",
  Auto: "Auto",
  // Replay chart tools
  "Drawing tools": "Herramientas de dibujo", "Move / pan": "Mover", "Trend line": "Línea de tendencia", "Ray": "Rayo", "Horizontal line": "Línea horizontal", "Vertical line": "Línea vertical", "Rectangle": "Rectángulo", "Fibonacci retracement": "Retroceso de Fibonacci", "Delete drawing": "Eliminar dibujo", "Clear all drawings": "Borrar todos los dibujos", "Tap again to clear all drawings": "Toca otra vez para borrar todo", "Tap the second point": "Toca el segundo punto", "Tap or drag on the chart to draw": "Toca o arrastra en el gráfico para dibujar", "Tap on the chart to place the line": "Toca el gráfico para colocar la línea", "Zoom out": "Alejar", "Zoom in": "Acercar", "Go to the latest candle": "Ir a la última vela",
  // Exit reason
  "How did the trade close?": "¿Cómo se cerró la operación?",
  "Still open": "Aún abierta",
  "Take profit hit": "Take profit alcanzado",
  "Stop loss hit": "Stop loss alcanzado",
  "Closed manually": "Cerrada manualmente",
  "Pick TP, SL or break-even and the exit price is filled in for you. Left on “Still open” with an exit price, we work it out from the prices.": "Elige TP, SL o punto de equilibrio y el precio de salida se rellena solo. Si dejas “Aún abierta” con un precio de salida, lo deducimos de los precios.",
  "How your trades closed": "Cómo se cerraron tus operaciones",
};

const DICTS: Record<Lang, Dict> = { en: {}, fr, es };

/** Translate English UI text. Titles like "Currency strength · H1" are translated part by part. */
export function translate(lang: Lang, text: string): string {
  if (lang === "en" || !text) return text;
  const d = DICTS[lang];
  if (d[text]) return d[text];
  if (text.includes(" · ")) return text.split(" · ").map((p) => d[p] ?? p).join(" · ");
  return text;
}

export const isLang = (v: unknown): v is Lang => LANGS.some((l) => l.code === v);
