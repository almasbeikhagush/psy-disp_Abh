/* Учёт пациентов республиканской специализированной психиатрической больницы.
   Шаг 1: база и список. Шаг 2: карточка. Шаг 3: визиты. Шаг 4: отчёты и PDF.
   Шаг 5: защита форм, сессия, резервная копия. Шаг 6: нагрузка и сдача.
   Шаг 7: перенос базы и горячие клавиши. Шаг 8: помощь и защита удаления. */
(function () {
    'use strict';

    var DB_KEY = 'psych_db';
    var BACKUP_KEY = 'psych_backup_at';
    var AUTH_KEY = 'psych_auth';
    var ROLE_KEY = 'psych_role';
    var ACTIVITY_KEY = 'psych_seen';
    var PAGE_SIZE = 10;
    var IDLE_MS = 30 * 60 * 1000;
    var SESSION_TEXT = 'Сессия истекла из соображений безопасности. Войдите снова';
    var FORMAT_ERROR = 'Неверный формат файла базы данных';
    var LIMIT = { name: 80, phone: 80, address: 250, text: 2000, icd: 120, passport: 80, workplace: 120 };
    var lastStamp = 0;
    var pendingImport = null;
    var dbCache = null;
    var dbLocked = false;
    var lastIssued = 0;
    var patientIndex = {};
    var visitIndex = {};
    var staffIndex = {};

    /* Справочник кодов МКБ-10 главы V. В карточку пишется только код. */
    var ICD = [
        { code: 'F00', title: 'Деменция при болезни Альцгеймера' },
        { code: 'F00.0', title: 'Деменция при болезни Альцгеймера с ранним началом' },
        { code: 'F00.1', title: 'Деменция при болезни Альцгеймера с поздним началом' },
        { code: 'F00.2', title: 'Деменция при болезни Альцгеймера атипичная или смешанного типа' },
        { code: 'F00.9', title: 'Деменция при болезни Альцгеймера неуточнённая' },
        { code: 'F01', title: 'Сосудистая деменция' },
        { code: 'F01.0', title: 'Сосудистая деменция с острым началом' },
        { code: 'F01.1', title: 'Мультиинфарктная деменция' },
        { code: 'F01.2', title: 'Подкорковая сосудистая деменция' },
        { code: 'F01.3', title: 'Смешанная корковая и подкорковая сосудистая деменция' },
        { code: 'F01.8', title: 'Другая сосудистая деменция' },
        { code: 'F01.9', title: 'Сосудистая деменция неуточнённая' },
        { code: 'F02', title: 'Деменция при других болезнях' },
        { code: 'F03', title: 'Деменция неуточнённая' },
        { code: 'F04', title: 'Органический амнестический синдром' },
        { code: 'F05', title: 'Делирий, не вызванный алкоголем или другими психоактивными веществами' },
        { code: 'F05.0', title: 'Делирий, не возникающий на фоне деменции' },
        { code: 'F05.1', title: 'Делирий, возникающий на фоне деменции' },
        { code: 'F05.8', title: 'Другой делирий' },
        { code: 'F05.9', title: 'Делирий неуточнённый' },
        { code: 'F06', title: 'Психические расстройства вследствие повреждения мозга' },
        { code: 'F06.0', title: 'Органический галлюциноз' },
        { code: 'F06.1', title: 'Органическое кататоническое состояние' },
        { code: 'F06.2', title: 'Органическое бредовое расстройство' },
        { code: 'F06.3', title: 'Органические расстройства настроения' },
        { code: 'F06.4', title: 'Органическое тревожное расстройство' },
        { code: 'F06.5', title: 'Органическое диссоциативное расстройство' },
        { code: 'F06.6', title: 'Органическое эмоционально лабильное расстройство' },
        { code: 'F06.7', title: 'Лёгкое когнитивное расстройство' },
        { code: 'F06.8', title: 'Другие уточнённые психические расстройства вследствие повреждения мозга' },
        { code: 'F06.9', title: 'Психическое расстройство вследствие повреждения мозга неуточнённое' },
        { code: 'F07', title: 'Расстройства личности и поведения вследствие болезни мозга' },
        { code: 'F07.0', title: 'Расстройство личности органической этиологии' },
        { code: 'F07.1', title: 'Постэнцефалитный синдром' },
        { code: 'F07.2', title: 'Постконтузионный синдром' },
        { code: 'F07.8', title: 'Другие органические расстройства личности и поведения' },
        { code: 'F07.9', title: 'Органическое расстройство личности и поведения неуточнённое' },
        { code: 'F09', title: 'Органическое или симптоматическое психическое расстройство неуточнённое' },
        { code: 'F10', title: 'Расстройства вследствие употребления алкоголя' },
        { code: 'F10.0', title: 'Острая интоксикация алкоголем' },
        { code: 'F10.1', title: 'Употребление алкоголя с вредными последствиями' },
        { code: 'F10.2', title: 'Синдром зависимости от алкоголя' },
        { code: 'F10.3', title: 'Абстинентное состояние вследствие употребления алкоголя' },
        { code: 'F10.4', title: 'Абстинентное состояние с делирием вследствие употребления алкоголя' },
        { code: 'F10.5', title: 'Психотическое расстройство вследствие употребления алкоголя' },
        { code: 'F10.6', title: 'Амнестический синдром вследствие употребления алкоголя' },
        { code: 'F10.7', title: 'Резидуальные и отсроченные психотические расстройства вследствие употребления алкоголя' },
        { code: 'F11', title: 'Расстройства вследствие употребления опиоидов' },
        { code: 'F12', title: 'Расстройства вследствие употребления каннабиноидов' },
        { code: 'F13', title: 'Расстройства вследствие употребления седативных или снотворных средств' },
        { code: 'F14', title: 'Расстройства вследствие употребления кокаина' },
        { code: 'F15', title: 'Расстройства вследствие употребления других стимуляторов' },
        { code: 'F16', title: 'Расстройства вследствие употребления галлюциногенов' },
        { code: 'F17', title: 'Расстройства вследствие употребления табака' },
        { code: 'F18', title: 'Расстройства вследствие употребления летучих растворителей' },
        { code: 'F19', title: 'Расстройства вследствие сочетанного употребления наркотиков' },
        { code: 'F20', title: 'Шизофрения' },
        { code: 'F20.0', title: 'Параноидная шизофрения' },
        { code: 'F20.1', title: 'Гебефренная шизофрения' },
        { code: 'F20.2', title: 'Кататоническая шизофрения' },
        { code: 'F20.3', title: 'Недифференцированная шизофрения' },
        { code: 'F20.4', title: 'Постшизофреническая депрессия' },
        { code: 'F20.5', title: 'Остаточная шизофрения' },
        { code: 'F20.6', title: 'Простой тип шизофрении' },
        { code: 'F20.8', title: 'Другой тип шизофрении' },
        { code: 'F20.9', title: 'Шизофрения неуточнённая' },
        { code: 'F21', title: 'Шизотипическое расстройство' },
        { code: 'F22', title: 'Хронические бредовые расстройства' },
        { code: 'F22.0', title: 'Бредовое расстройство' },
        { code: 'F22.8', title: 'Другие хронические бредовые расстройства' },
        { code: 'F22.9', title: 'Хроническое бредовое расстройство неуточнённое' },
        { code: 'F23', title: 'Острые и преходящие психотические расстройства' },
        { code: 'F23.0', title: 'Острое полиморфное психотическое расстройство без симптомов шизофрении' },
        { code: 'F23.1', title: 'Острое полиморфное психотическое расстройство с симптомами шизофрении' },
        { code: 'F23.2', title: 'Острое шизофреноподобное психотическое расстройство' },
        { code: 'F23.3', title: 'Другие острые преимущественно бредовые психотические расстройства' },
        { code: 'F23.8', title: 'Другие острые и преходящие психотические расстройства' },
        { code: 'F23.9', title: 'Острое и преходящее психотическое расстройство неуточнённое' },
        { code: 'F24', title: 'Индуцированное бредовое расстройство' },
        { code: 'F25', title: 'Шизоаффективное расстройство' },
        { code: 'F25.0', title: 'Шизоаффективное расстройство, маниакальный тип' },
        { code: 'F25.1', title: 'Шизоаффективное расстройство, депрессивный тип' },
        { code: 'F25.2', title: 'Шизоаффективное расстройство, смешанный тип' },
        { code: 'F25.8', title: 'Другие шизоаффективные расстройства' },
        { code: 'F25.9', title: 'Шизоаффективное расстройство неуточнённое' },
        { code: 'F28', title: 'Другие неорганические психотические расстройства' },
        { code: 'F29', title: 'Неорганический психоз неуточнённый' },
        { code: 'F30', title: 'Маниакальный эпизод' },
        { code: 'F30.0', title: 'Гипомания' },
        { code: 'F30.1', title: 'Мания без психотических симптомов' },
        { code: 'F30.2', title: 'Мания с психотическими симптомами' },
        { code: 'F30.8', title: 'Другие маниакальные эпизоды' },
        { code: 'F30.9', title: 'Маниакальный эпизод неуточнённый' },
        { code: 'F31', title: 'Биполярное аффективное расстройство' },
        { code: 'F31.0', title: 'Биполярное расстройство, текущий эпизод гипомании' },
        { code: 'F31.1', title: 'Биполярное расстройство, текущий эпизод мании без психотических симптомов' },
        { code: 'F31.2', title: 'Биполярное расстройство, текущий эпизод мании с психотическими симптомами' },
        { code: 'F31.3', title: 'Биполярное расстройство, текущий эпизод лёгкой или умеренной депрессии' },
        { code: 'F31.4', title: 'Биполярное расстройство, текущий эпизод тяжёлой депрессии без психотических симптомов' },
        { code: 'F31.5', title: 'Биполярное расстройство, текущий эпизод тяжёлой депрессии с психотическими симптомами' },
        { code: 'F31.6', title: 'Биполярное расстройство, текущий эпизод смешанного характера' },
        { code: 'F31.7', title: 'Биполярное расстройство, текущая ремиссия' },
        { code: 'F31.8', title: 'Другие биполярные аффективные расстройства' },
        { code: 'F31.9', title: 'Биполярное аффективное расстройство неуточнённое' },
        { code: 'F32', title: 'Депрессивный эпизод' },
        { code: 'F32.0', title: 'Депрессивный эпизод лёгкой степени' },
        { code: 'F32.1', title: 'Депрессивный эпизод средней степени' },
        { code: 'F32.2', title: 'Депрессивный эпизод тяжёлой степени без психотических симптомов' },
        { code: 'F32.3', title: 'Депрессивный эпизод тяжёлой степени с психотическими симптомами' },
        { code: 'F32.8', title: 'Другие депрессивные эпизоды' },
        { code: 'F32.9', title: 'Депрессивный эпизод неуточнённый' },
        { code: 'F33', title: 'Рекуррентное депрессивное расстройство' },
        { code: 'F33.0', title: 'Рекуррентное депрессивное расстройство, текущий эпизод лёгкой степени' },
        { code: 'F33.1', title: 'Рекуррентное депрессивное расстройство, текущий эпизод средней степени' },
        { code: 'F33.2', title: 'Рекуррентное депрессивное расстройство, текущий эпизод тяжёлой степени без психотических симптомов' },
        { code: 'F33.3', title: 'Рекуррентное депрессивное расстройство, текущий эпизод тяжёлой степени с психотическими симптомами' },
        { code: 'F33.4', title: 'Рекуррентное депрессивное расстройство, текущее состояние ремиссии' },
        { code: 'F33.8', title: 'Другие рекуррентные депрессивные расстройства' },
        { code: 'F33.9', title: 'Рекуррентное депрессивное расстройство неуточнённое' },
        { code: 'F34', title: 'Устойчивые расстройства настроения' },
        { code: 'F34.0', title: 'Циклотимия' },
        { code: 'F34.1', title: 'Дистимия' },
        { code: 'F34.8', title: 'Другие устойчивые расстройства настроения' },
        { code: 'F34.9', title: 'Устойчивое расстройство настроения неуточнённое' },
        { code: 'F38', title: 'Другие расстройства настроения' },
        { code: 'F39', title: 'Расстройство настроения неуточнённое' },
        { code: 'F40', title: 'Фобические тревожные расстройства' },
        { code: 'F40.0', title: 'Агорафобия' },
        { code: 'F40.1', title: 'Социальные фобии' },
        { code: 'F40.2', title: 'Специфические изолированные фобии' },
        { code: 'F40.8', title: 'Другие фобические тревожные расстройства' },
        { code: 'F40.9', title: 'Фобическое тревожное расстройство неуточнённое' },
        { code: 'F41', title: 'Другие тревожные расстройства' },
        { code: 'F41.0', title: 'Паническое расстройство' },
        { code: 'F41.1', title: 'Генерализованное тревожное расстройство' },
        { code: 'F41.2', title: 'Смешанное тревожное и депрессивное расстройство' },
        { code: 'F41.3', title: 'Другие смешанные тревожные расстройства' },
        { code: 'F41.8', title: 'Другие уточнённые тревожные расстройства' },
        { code: 'F41.9', title: 'Тревожное расстройство неуточнённое' },
        { code: 'F42', title: 'Обсессивно-компульсивное расстройство' },
        { code: 'F42.0', title: 'Преимущественно навязчивые мысли или размышления' },
        { code: 'F42.1', title: 'Преимущественно компульсивные действия' },
        { code: 'F42.2', title: 'Смешанные навязчивые мысли и действия' },
        { code: 'F42.8', title: 'Другие обсессивно-компульсивные расстройства' },
        { code: 'F42.9', title: 'Обсессивно-компульсивное расстройство неуточнённое' },
        { code: 'F43', title: 'Реакция на тяжёлый стресс и нарушения адаптации' },
        { code: 'F43.0', title: 'Острая реакция на стресс' },
        { code: 'F43.1', title: 'Посттравматическое стрессовое расстройство' },
        { code: 'F43.2', title: 'Расстройство приспособительных реакций' },
        { code: 'F43.8', title: 'Другие реакции на тяжёлый стресс' },
        { code: 'F43.9', title: 'Реакция на тяжёлый стресс неуточнённая' },
        { code: 'F44', title: 'Диссоциативные расстройства' },
        { code: 'F44.0', title: 'Диссоциативная амнезия' },
        { code: 'F44.1', title: 'Диссоциативная фуга' },
        { code: 'F44.2', title: 'Диссоциативный ступор' },
        { code: 'F44.4', title: 'Диссоциативные двигательные расстройства' },
        { code: 'F44.5', title: 'Диссоциативные конвульсии' },
        { code: 'F44.6', title: 'Диссоциативная анестезия или потеря чувственного восприятия' },
        { code: 'F44.7', title: 'Смешанные диссоциативные расстройства' },
        { code: 'F44.8', title: 'Другие диссоциативные расстройства' },
        { code: 'F44.9', title: 'Диссоциативное расстройство неуточнённое' },
        { code: 'F45', title: 'Соматоформные расстройства' },
        { code: 'F45.0', title: 'Соматизированное расстройство' },
        { code: 'F45.1', title: 'Недифференцированное соматоформное расстройство' },
        { code: 'F45.2', title: 'Ипохондрическое расстройство' },
        { code: 'F45.3', title: 'Соматоформная дисфункция вегетативной нервной системы' },
        { code: 'F45.4', title: 'Устойчивое соматоформное болевое расстройство' },
        { code: 'F45.8', title: 'Другие соматоформные расстройства' },
        { code: 'F45.9', title: 'Соматоформное расстройство неуточнённое' },
        { code: 'F48', title: 'Другие невротические расстройства' },
        { code: 'F48.0', title: 'Неврастения' },
        { code: 'F48.1', title: 'Синдром деперсонализации-дереализации' },
        { code: 'F48.8', title: 'Другие уточнённые невротические расстройства' },
        { code: 'F48.9', title: 'Невротическое расстройство неуточнённое' },
        { code: 'F50', title: 'Расстройства приёма пищи' },
        { code: 'F50.0', title: 'Нервная анорексия' },
        { code: 'F50.1', title: 'Атипичная нервная анорексия' },
        { code: 'F50.2', title: 'Нервная булимия' },
        { code: 'F50.3', title: 'Атипичная нервная булимия' },
        { code: 'F50.4', title: 'Переедание, связанное с другими психологическими расстройствами' },
        { code: 'F50.5', title: 'Рвота, связанная с другими психологическими расстройствами' },
        { code: 'F50.8', title: 'Другие расстройства приёма пищи' },
        { code: 'F50.9', title: 'Расстройство приёма пищи неуточнённое' },
        { code: 'F51', title: 'Расстройства сна неорганической этиологии' },
        { code: 'F51.0', title: 'Бессонница неорганической этиологии' },
        { code: 'F51.1', title: 'Сонливость неорганической этиологии' },
        { code: 'F51.2', title: 'Расстройство режима сна и бодрствования неорганической этиологии' },
        { code: 'F51.3', title: 'Снохождение' },
        { code: 'F51.4', title: 'Ужасы во время сна' },
        { code: 'F51.5', title: 'Кошмары' },
        { code: 'F51.8', title: 'Другие расстройства сна неорганической этиологии' },
        { code: 'F51.9', title: 'Расстройство сна неорганической этиологии неуточнённое' },
        { code: 'F60', title: 'Специфические расстройства личности' },
        { code: 'F60.0', title: 'Параноидное расстройство личности' },
        { code: 'F60.1', title: 'Шизоидное расстройство личности' },
        { code: 'F60.2', title: 'Диссоциальное расстройство личности' },
        { code: 'F60.3', title: 'Эмоционально неустойчивое расстройство личности' },
        { code: 'F60.4', title: 'Истерическое расстройство личности' },
        { code: 'F60.5', title: 'Ананкастное расстройство личности' },
        { code: 'F60.6', title: 'Тревожное расстройство личности' },
        { code: 'F60.7', title: 'Расстройство типа зависимой личности' },
        { code: 'F60.8', title: 'Другие специфические расстройства личности' },
        { code: 'F60.9', title: 'Расстройство личности неуточнённое' },
        { code: 'F61', title: 'Смешанные и другие расстройства личности' },
        { code: 'F62', title: 'Стойкие изменения личности, не связанные с повреждением мозга' },
        { code: 'F63', title: 'Расстройства привычек и влечений' },
        { code: 'F63.0', title: 'Патологическое влечение к азартным играм' },
        { code: 'F70', title: 'Умственная отсталость лёгкой степени' },
        { code: 'F70.0', title: 'Умственная отсталость лёгкой степени без нарушений поведения' },
        { code: 'F70.1', title: 'Умственная отсталость лёгкой степени со значительными нарушениями поведения' },
        { code: 'F71', title: 'Умственная отсталость умеренная' },
        { code: 'F72', title: 'Умственная отсталость тяжёлая' },
        { code: 'F73', title: 'Умственная отсталость глубокая' },
        { code: 'F78', title: 'Другие формы умственной отсталости' },
        { code: 'F79', title: 'Умственная отсталость неуточнённая' },
        { code: 'F80', title: 'Специфические расстройства развития речи и языка' },
        { code: 'F81', title: 'Специфические расстройства развития учебных навыков' },
        { code: 'F82', title: 'Специфические расстройства развития моторной функции' },
        { code: 'F83', title: 'Смешанные специфические расстройства психологического развития' },
        { code: 'F84', title: 'Общие расстройства психологического развития' },
        { code: 'F84.0', title: 'Детский аутизм' },
        { code: 'F84.1', title: 'Атипичный аутизм' },
        { code: 'F84.2', title: 'Синдром Ретта' },
        { code: 'F84.3', title: 'Другое дезинтегративное расстройство детского возраста' },
        { code: 'F84.5', title: 'Синдром Аспергера' },
        { code: 'F84.8', title: 'Другие общие расстройства психологического развития' },
        { code: 'F84.9', title: 'Общее расстройство психологического развития неуточнённое' },
        { code: 'F90', title: 'Гиперкинетические расстройства' },
        { code: 'F90.0', title: 'Нарушение активности и внимания' },
        { code: 'F90.1', title: 'Гиперкинетическое расстройство поведения' },
        { code: 'F91', title: 'Расстройства поведения' },
        { code: 'F92', title: 'Смешанные расстройства поведения и эмоций' },
        { code: 'F93', title: 'Эмоциональные расстройства, начало которых специфично для детского возраста' },
        { code: 'F94', title: 'Расстройства социального функционирования, начало которых специфично для детского возраста' },
        { code: 'F95', title: 'Тики' },
        { code: 'F98', title: 'Другие эмоциональные расстройства и расстройства поведения с началом в детском возрасте' },
        { code: 'F99', title: 'Психическое расстройство без дополнительных уточнений' }
    ];

    var GENDER = { male: 'Мужской', female: 'Женский' };
    var STATUS = { in_treatment: 'На лечении', discharged: 'Выписан' };
    var ROLES = {
        chief: { login: 'admin', password: 'admin', title: 'Главный администратор' },
        admin1: { login: 'admin2', password: 'admin2', title: 'Администратор 1' },
        admin2: { login: 'admin3', password: 'admin3', title: 'Администратор 2' }
    };
    var OBSERVATION = ['Д', 'Д-1', 'Д-2', 'Д-3', 'Д-4', 'Д-5', 'АДН', 'АПНЛ', 'К'];
    var DISABILITY = ['Нет', '1 группа', '2 группа', '3 группа'];
    var MARITAL = ['Холост/Не замужем', 'Женат/Замужем', 'Разведен(а)', 'Вдовец/Вдова'];
    var PROFILE_KEYS = [
        'last_name', 'first_name', 'middle_name', 'birth_date', 'gender', 'passport', 'phones',
        'address_reg', 'address_live', 'marital_status', 'icd', 'diagnosis', 'observation_type',
        'disability', 'chronic_diseases', 'date_admission', 'date_discharge', 'workplace'
    ];

    var ui = {
        screen: 'list',
        patientId: null,
        query: '',
        status: '',
        page: 1,
        sortKey: 'name',
        sortDir: 'asc',
        loginError: '',
        modal: false,
        confirm: '',
        draft: null,
        errors: {},
        visitMode: '',
        visitId: null,
        visitDraft: null,
        visitErrors: {},
        visitBase: null,
        reportPick: '',
        reportCode: '',
        loginNote: '',
        discard: '',
        saving: false,
        pdfBusy: false,
        dataMode: '',
        formBase: null,
        resetAsk: false,
        importError: '',
        help: false,
        staffQuery: '',
        staffPage: 1,
        staffId: null,
        staffModal: false,
        staffDraft: null,
        staffErrors: {},
        staffBase: null,
        staffConfirm: false,
        auditPage: 1,
        auditConfirm: false,
        auditExportMark: '',
        observeOpen: false,
        observeForm: false,
        observeId: null
    };

    var app = document.getElementById('app');

    function esc(value) {
        return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
        });
    }

    function pad(n) { return String(n).padStart(2, '0'); }

    function todayISO() {
        var d = new Date();
        return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
    }

    /* Date.now() сам по себе повторяется в одну миллисекунду.
       Случайные три цифры помещаются в целое число и не теряются. */
    function nextId() {
        var id = Date.now() * 1000 + Math.floor(Math.random() * 1000);
        if (id <= lastIssued) id = lastIssued + 1;
        lastIssued = id;
        return id;
    }

    function rememberId(id) {
        var num = Number(id);
        if (num > lastIssued) lastIssued = num;
    }

    function isRealDate(iso) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
        var p = iso.split('-').map(Number);
        var dt = new Date(p[0], p[1] - 1, p[2]);
        return dt.getFullYear() === p[0] && dt.getMonth() === p[1] - 1 && dt.getDate() === p[2];
    }

    function formatDate(iso) {
        if (!isRealDate(iso)) return '—';
        var p = iso.split('-');
        return p[2] + '.' + p[1] + '.' + p[0];
    }

    function plural(n, one, few, many) {
        var n10 = n % 10;
        var n100 = n % 100;
        if (n10 === 1 && n100 !== 11) return one;
        if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return few;
        return many;
    }

    function ageLabel(iso) {
        if (!isRealDate(iso)) return '';
        var p = iso.split('-').map(Number);
        var now = new Date();
        var age = now.getFullYear() - p[0];
        var month = now.getMonth() + 1;
        if (month < p[1] || (month === p[1] && now.getDate() < p[2])) age -= 1;
        if (age < 0) return '';
        return age + ' ' + plural(age, 'год', 'года', 'лет');
    }

    function ageNumber(iso) {
        if (!isRealDate(iso)) return '';
        var p = iso.split('-').map(Number);
        var now = new Date();
        var age = now.getFullYear() - p[0];
        var month = now.getMonth() + 1;
        if (month < p[1] || (month === p[1] && now.getDate() < p[2])) age -= 1;
        if (age < 0) return '';
        return String(age);
    }

    function clean(value) {
        return String(value || '').trim().replace(/\s+/g, ' ');
    }

    function normalizeObservation(value) {
        var text = clean(value).toUpperCase().replace(/\s+/g, '');
        if (text === 'Д1' || text === 'Д-1') return 'Д-1';
        if (text === 'Д2' || text === 'Д-2') return 'Д-2';
        if (text === 'Д3' || text === 'Д-3') return 'Д-3';
        if (text === 'Д4' || text === 'Д-4') return 'Д-4';
        if (text === 'Д5' || text === 'Д-5') return 'Д-5';
        if (OBSERVATION.indexOf(text) >= 0) return text;
        return clean(value);
    }

    function fullName(p) {
        return [p.last_name, p.first_name, p.middle_name].filter(Boolean).join(' ');
    }

    /* Фамилия и инициалы: Иванов И.П. */
    function shortName(p) {
        var last = clean(p.last_name);
        var first = clean(p.first_name);
        var middle = clean(p.middle_name);
        var initials = '';
        if (first) initials += first.charAt(0) + '.';
        if (middle) initials += middle.charAt(0) + '.';
        return initials ? last + ' ' + initials : last;
    }

    function patientIcd(p) {
        return clean(p && (p.icd || p.icd10_code));
    }

    function patientPhones(p) {
        return clean(p && (p.phones || p.phone));
    }

    function patientReg(p) {
        return clean(p && (p.address_reg || p.address));
    }

    function blankProfile() {
        return {
            last_name: '', first_name: '', middle_name: '', birth_date: '', gender: '',
            passport: '', phones: '', address_reg: '', address_live: '', marital_status: '',
            icd: '', icdText: '', diagnosis: '', observation_type: '', disability: '',
            chronic_diseases: '', date_admission: '', date_discharge: '', workplace: '',
            status: 'in_treatment'
        };
    }

    function profileSnapshot(p) {
        var snap = blankProfile();
        if (!p) return snap;
        snap.last_name = clean(p.last_name);
        snap.first_name = clean(p.first_name);
        snap.middle_name = clean(p.middle_name);
        snap.birth_date = p.birth_date || '';
        snap.gender = p.gender || '';
        snap.passport = clean(p.passport);
        snap.phones = patientPhones(p);
        snap.address_reg = patientReg(p);
        snap.address_live = clean(p.address_live);
        snap.marital_status = p.marital_status || '';
        snap.icd = patientIcd(p);
        snap.diagnosis = clean(p.diagnosis);
        snap.observation_type = normalizeObservation(p.observation_type);
        snap.disability = p.disability || '';
        snap.chronic_diseases = clean(p.chronic_diseases);
        snap.date_admission = p.date_admission || '';
        snap.date_discharge = p.date_discharge || '';
        snap.workplace = clean(p.workplace);
        snap.status = p.status === 'discharged' ? 'discharged' : 'in_treatment';
        return snap;
    }

    function lastVisitDate(patientId) {
        loadDB();
        var list = visitIndex[String(patientId)] || [];
        for (var i = 0; i < list.length; i++) {
            if (isRealDate(list[i].date)) return list[i].date;
        }
        return '';
    }

    function comparePatients(a, b) {
        var dir = ui.sortDir === 'desc' ? -1 : 1;
        var key = ui.sortKey;
        var left = '';
        var right = '';
        if (key === 'birth') {
            left = isRealDate(a.birth_date) ? a.birth_date : '';
            right = isRealDate(b.birth_date) ? b.birth_date : '';
        } else if (key === 'icd') {
            left = clean(a.icd);
            right = clean(b.icd);
        } else if (key === 'observe') {
            left = normalizeObservation(a.observation_type);
            right = normalizeObservation(b.observation_type);
        } else if (key === 'status') {
            left = a.status === 'discharged' ? 'Выписан' : 'На лечении';
            right = b.status === 'discharged' ? 'Выписан' : 'На лечении';
        } else {
            left = fullName(a);
            right = fullName(b);
        }
        if (!left || !right) {
            if (!left && !right) return fullName(a).localeCompare(fullName(b), 'ru');
            return left ? -1 : 1;
        }
        var cmp = String(left).localeCompare(String(right), 'ru', { numeric: true });
        if (!cmp) cmp = fullName(a).localeCompare(fullName(b), 'ru');
        return cmp * dir;
    }

    function icdByCode(code) {
        return ICD.find(function (item) { return item.code === code; }) || null;
    }

    function icdLabel(code) {
        var item = icdByCode(code);
        return item ? item.code + ' — ' + item.title : '';
    }

    function findPatient(id) {
        loadDB();
        return patientIndex[String(id)] || null;
    }

    function draftFrom(p) {
        var snap = profileSnapshot(p);
        snap.icdText = snap.icd ? (icdLabel(snap.icd) || snap.icd) : '';
        return snap;
    }

    /* --- База --- */

    function emptyDB() {
        return { patients: [], visits: [], staff: [], audit_logs: [] };
    }

    function isRecord(item) {
        return !!item && typeof item === 'object' && !Array.isArray(item);
    }

    function indexDB(db) {
        patientIndex = {};
        visitIndex = {};
        staffIndex = {};
        db.patients.forEach(function (p) {
            if (p && p.id != null) {
                patientIndex[String(p.id)] = p;
                rememberId(p.id);
            }
        });
        db.visits.forEach(function (v) {
            if (!v || v.patient_id == null) return;
            var key = String(v.patient_id);
            if (!visitIndex[key]) visitIndex[key] = [];
            visitIndex[key].push(v);
            rememberId(v.id);
        });
        (db.staff || []).forEach(function (person) {
            if (person && person.id != null) {
                staffIndex[String(person.id)] = person;
                rememberId(person.id);
            }
        });
        Object.keys(visitIndex).forEach(function (key) {
            visitIndex[key].sort(function (a, b) {
                if (a.date === b.date) return Number(b.id) - Number(a.id);
                return a.date < b.date ? 1 : -1;
            });
        });
    }

    function loadDB() {
        if (dbCache) return dbCache;
        try {
            var text = localStorage.getItem(DB_KEY);
            if (!text) {
                dbLocked = false;
                dbCache = emptyDB();
                indexDB(dbCache);
                return dbCache;
            }
            var raw = JSON.parse(text);
            if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('shape');
            if (!Array.isArray(raw.patients) || !Array.isArray(raw.visits)) throw new Error('shape');
            if (raw.staff != null && !Array.isArray(raw.staff)) throw new Error('shape');
            if (raw.audit_logs != null && !Array.isArray(raw.audit_logs)) throw new Error('shape');
            dbLocked = false;
            dbCache = {
                patients: raw.patients.filter(isRecord),
                visits: raw.visits.filter(isRecord),
                staff: Array.isArray(raw.staff) ? raw.staff.filter(isRecord) : [],
                audit_logs: Array.isArray(raw.audit_logs) ? raw.audit_logs.filter(isRecord) : []
            };
            var known = {};
            dbCache.patients.forEach(function (p) {
                if (p.id != null) known[String(p.id)] = true;
            });
            var kept = dbCache.visits.filter(function (v) {
                return known[String(v.patient_id)];
            });
            var dropped = kept.length !== dbCache.visits.length;
            dbCache.visits = kept;
            indexDB(dbCache);
            if (dropped) {
                try { localStorage.setItem(DB_KEY, JSON.stringify(dbCache)); } catch (err) { /* копия останется при следующем сохранении */ }
            }
            return dbCache;
        } catch (err) {
            dbLocked = true;
            dbCache = emptyDB();
            indexDB(dbCache);
            return dbCache;
        }
    }

    function saveDB(db) {
        if (dbLocked) {
            dbCache = null;
            toast('База повреждена. Загрузите резервную копию или начните с пустой базы.');
            return false;
        }
        var safe = {
            patients: (db.patients || []).filter(isRecord),
            visits: (db.visits || []).filter(isRecord),
            staff: (db.staff || []).filter(isRecord),
            audit_logs: (db.audit_logs || []).filter(isRecord)
        };
        try {
            localStorage.setItem(DB_KEY, JSON.stringify(safe));
        } catch (err) {
            dbCache = null;
            toast('Не удалось записать базу. Скачайте резервную копию и освободите место в браузере.');
            return false;
        }
        dbCache = safe;
        indexDB(dbCache);
        return true;
    }

    function ensureDB() {
        try {
            if (!localStorage.getItem(DB_KEY)) saveDB(emptyDB());
            else loadDB();
        } catch (err) {
            dbLocked = true;
            dbCache = emptyDB();
            indexDB(dbCache);
        }
    }

    function backupDue() {
        if (dbLocked) return false;
        var db = loadDB();
        if (!(db.patients || []).length && !(db.visits || []).length) return false;
        var at = '';
        try { at = localStorage.getItem(BACKUP_KEY) || ''; } catch (err) { at = ''; }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(at)) return true;
        var then = new Date(at + 'T00:00:00');
        var now = new Date(todayISO() + 'T00:00:00');
        return (now - then) / 86400000 >= 7;
    }

    function markBackup() {
        try { localStorage.setItem(BACKUP_KEY, todayISO()); } catch (err) { /* копия уже скачана, отметка не обязательна */ }
    }

    function banner() {
        var html = '';
        if (dbLocked) {
            html += '<div class="db-banner" role="alert"><strong>База в браузере повреждена.</strong> ' +
                'Показан пустой список. Загрузите резервную копию через «Настройки» или ' +
                '<button type="button" class="btn-small" data-action="ask-reset-db">начните с пустой базы</button>.</div>';
        } else if (backupDue()) {
            html += '<div class="db-banner backup-banner" role="status"><strong>Пора сделать резервную копию.</strong> ' +
                'Копии нет или ей больше 7 дней. ' +
                '<button type="button" class="btn-small" data-action="backup">Скачать резервную копию</button></div>';
        }
        return html;
    }

    function currentRole() {
        try {
            var id = sessionStorage.getItem(ROLE_KEY);
            return ROLES[id] ? id : '';
        } catch (err) {
            return '';
        }
    }

    function isAuthed() {
        try { return sessionStorage.getItem(AUTH_KEY) === '1' && !!currentRole(); }
        catch (err) { return false; }
    }

    function isChief() {
        return currentRole() === 'chief';
    }

    function roleTitle() {
        var id = currentRole();
        return id ? ROLES[id].title : '';
    }

    function denyAccess() {
        toast('Недостаточно прав', 'error');
    }

    function quotedName(person) {
        return '"' + fullName(person) + '"';
    }

    function nowStamp() {
        var d = new Date();
        return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' +
            pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
    }

    function formatStamp(value) {
        var match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/);
        if (!match) return '—';
        return match[3] + '.' + match[2] + '.' + match[1] + ' ' + match[4] + ':' + match[5] + ':' + match[6];
    }

    function pushAudit(db, kind, text) {
        if (!db.audit_logs) db.audit_logs = [];
        db.audit_logs.push({
            id: nextId(),
            at: nowStamp(),
            role: currentRole(),
            roleTitle: roleTitle() || 'Неизвестный пользователь',
            kind: kind === 'create' || kind === 'delete' ? kind : 'update',
            text: text
        });
    }

    function toast(text, kind) {
        var box = document.getElementById('toasts');
        if (!box) return;
        var node = document.createElement('div');
        node.className = 'toast' + (kind === 'error' ? ' toast-error' : '');
        node.textContent = text;
        box.appendChild(node);
        setTimeout(function () {
            if (node.parentNode) node.parentNode.removeChild(node);
        }, 4000);
    }

    /* --- Список --- */

    function filteredPatients() {
        var q = ui.query.trim().toLowerCase();
        return loadDB().patients.filter(function (p) {
            if (!isRecord(p)) return false;
            if (ui.status && p.status !== ui.status) return false;
            if (!q) return true;
            var name = fullName(p).toLowerCase();
            var tokens = q.split(/\s+/).filter(Boolean);
            var nameHit = tokens.every(function (token) { return name.indexOf(token) !== -1; });
            var icdHit = patientIcd(p).toLowerCase().indexOf(q) !== -1;
            var dxHit = clean(p.diagnosis).toLowerCase().indexOf(q) !== -1;
            var obsHit = normalizeObservation(p.observation_type).toLowerCase().indexOf(q) !== -1 ||
                clean(p.observation_type).toLowerCase().indexOf(q) !== -1;
            return nameHit || icdHit || dxHit || obsHit;
        }).sort(comparePatients);
    }

    function sortPatients(key) {
        var allowed = { name: 1, birth: 1, icd: 1, observe: 1, status: 1 };
        if (!allowed[key]) return;
        if (ui.sortKey === key) ui.sortDir = ui.sortDir === 'asc' ? 'desc' : 'asc';
        else {
            ui.sortKey = key;
            ui.sortDir = 'asc';
        }
        render();
    }

    function sortHead(key, label) {
        var active = ui.sortKey === key;
        var aria = active ? (ui.sortDir === 'desc' ? 'descending' : 'ascending') : 'none';
        var mark = active ? (ui.sortDir === 'desc' ? '↓' : '↑') : '';
        return '<th aria-sort="' + aria + '"><button type="button" class="th-sort" data-action="sort" data-sort="' + key + '">' +
            label + (mark ? '<span class="sort-mark" aria-hidden="true">' + mark + '</span>' : '') + '</button></th>';
    }

    function pageOf(list) {
        var pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
        if (ui.page > pages) ui.page = pages;
        if (ui.page < 1) ui.page = 1;
        var start = (ui.page - 1) * PAGE_SIZE;
        return { rows: list.slice(start, start + PAGE_SIZE), total: list.length, pages: pages, start: start };
    }

    function header() {
        var section = ui.screen === 'card' ? 'list' : ui.screen;
        function navLink(action, label, key) {
            return '<button type="button" class="nav-link' + (section === key ? ' active' : '') + '" data-action="' + action + '">' + label + '</button>';
        }
        return '<header class="site-header"><div class="header-inner">' +
            '<div class="brand"><span class="brand-title">Республиканская специализированная психиатрическая больница</span></div>' +
            '<div class="header-side"><nav class="nav" aria-label="Разделы">' +
            navLink('back', 'Пациенты', 'list') +
            navLink('staff', 'Сотрудники', 'staff') +
            navLink('reports', 'Отчеты', 'reports') +
            (isChief() ? navLink('audit', 'Журнал действий', 'audit') : '') +
            '</nav><div class="user-box"><span class="role-label">Вы вошли как: ' + esc(roleTitle()) + '</span>' +
            '<button type="button" class="btn-tool" data-action="help" title="Помощь">' +
            '<svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm1 15h-2v-2h2v2zm1.1-6.5-.9.9c-.7.7-1.2 1.3-1.2 2.6h-2v-.5c0-1.1.4-2.1 1.2-2.8l1.2-1.3A1.7 1.7 0 0 0 13.9 8a1.8 1.8 0 0 0-3.6 0H8.1a3.9 3.9 0 0 1 7.8 0c0 .9-.4 1.7-1 2.5z"/></svg>' +
            'Помощь</button>' +
            '<button type="button" class="btn-tool" data-action="settings" title="Настройки">' +
            '<svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M19.4 13.5a7.8 7.8 0 0 0 .1-1.5 7.8 7.8 0 0 0-.1-1.5l2-1.6-2-3.4-2.4 1a7.7 7.7 0 0 0-2.6-1.5L14 2h-4l-.4 2.5A7.7 7.7 0 0 0 7 6l-2.4-1-2 3.4 2 1.6a7.8 7.8 0 0 0 0 3l-2 1.6 2 3.4L7 16.9a7.7 7.7 0 0 0 2.6 1.5L10 22h4l.4-2.6a7.7 7.7 0 0 0 2.6-1.5l2.4 1.1 2-3.4-2-1.6zM12 15.5A3.5 3.5 0 1 1 12 8.5a3.5 3.5 0 0 1 0 7z"/></svg>' +
            'Настройки</button>' +
            '<button type="button" class="btn-logout" data-action="logout">Выйти</button></div></div></div></header>';
    }

    function renderLogin() {
        document.title = 'Вход — Республиканская специализированная психиатрическая больница';
        app.innerHTML = '<div class="login-page"><form class="login-card" data-form="login" autocomplete="off">' +
            '<h1>Вход</h1><p class="lead">Республиканская специализированная психиатрическая больница</p>' +
            (ui.loginNote ? '<p class="login-note">' + esc(ui.loginNote) + '</p>' : '') +
            (ui.loginError ? '<p class="login-error">' + esc(ui.loginError) + '</p>' : '') +
            '<div class="field"><label for="login">Логин</label><input id="login" name="login" autocomplete="username"></div>' +
            '<div class="field"><label for="password">Пароль</label><input id="password" name="password" type="password" autocomplete="current-password"></div>' +
            '<button type="submit" class="btn">Войти</button>' +
            '<p class="hint">Пароль выдаёт главный администратор. Карточки остаются в этом браузере: другой браузер их не увидит.</p></form></div>';
        var login = document.getElementById('login');
        if (login) login.focus();
    }

    function renderList() {
        document.title = 'Пациенты — Республиканская специализированная психиатрическая больница';
        var all = loadDB().patients;
        var list = filteredPatients();
        var page = pageOf(list);
        var body = page.rows.map(function (p) {
            var age = ageNumber(p.birth_date);
            var badge = p.status === 'discharged' ? 'badge-out' : 'badge-in';
            var status = STATUS[p.status] || 'На лечении';
            var icd = patientIcd(p);
            var diagnosis = clean(p.diagnosis);
            var observe = normalizeObservation(p.observation_type);
            var dx = '—';
            if (icd || diagnosis) {
                dx = (icd ? '<strong class="dx-code">' + esc(icd) + '</strong>' : '') +
                    (diagnosis ? '<span class="dx-text" title="' + esc(diagnosis) + '">' + esc(diagnosis) + '</span>' : '');
            }
            return '<tr class="patient-row" data-action="open" data-id="' + esc(p.id) + '">' +
                '<td class="name-cell clip" title="' + esc(shortName(p)) + '">' + esc(shortName(p)) + '</td>' +
                '<td class="nowrap">' + formatDate(p.birth_date) + (age ? ' <span class="age">(' + esc(age) + ')</span>' : '') + '</td>' +
                '<td class="dx-cell">' + dx + '</td>' +
                '<td class="observe-cell"><button type="button" class="badge badge-observe' + (observe ? '' : ' badge-empty') + '" data-action="observe-open" data-id="' + esc(p.id) + '" title="Вид наблюдения">' + esc(observe || '—') + '</button></td>' +
                '<td><span class="badge ' + badge + '">' + esc(status) + '</span></td>' +
                '<td class="action-cell"><button type="button" class="btn-small btn-open" data-action="open" data-id="' + esc(p.id) + '">' +
                '<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg>' +
                'Открыть</button></td></tr>';
        }).join('');

        var table = '';
        if (!all.length) {
            table = '<div class="empty"><strong>Нет добавленных пациентов. Нажмите «Добавить»</strong></div>';
        } else if (!list.length) {
            table = '<div class="empty"><strong>Никого не найдено</strong>Измените поиск или статус</div>';
        } else {
            table = '<div class="table-wrap"><table class="table patients-table"><thead><tr>' +
                sortHead('name', 'ФИО') +
                sortHead('birth', 'Дата рождения') +
                sortHead('icd', 'Диагноз и МКБ') +
                sortHead('observe', 'Вид наблюдения') +
                sortHead('status', 'Статус') +
                '<th>Действия</th>' +
                '</tr></thead><tbody>' + body + '</tbody></table></div>' + pager(page);
        }

        app.innerHTML = header() + '<main class="wrap">' + banner() + '<section class="panel">' +
            '<div class="page-head"><h1>Пациенты</h1>' +
            '<button type="button" class="btn" data-action="add">Добавить пациента</button></div>' +
            '<div class="toolbar">' +
            '<div class="field grow"><label for="q">Поиск</label>' +
            '<input id="q" type="search" maxlength="80" value="' + esc(ui.query) + '" placeholder="ФИО, код МКБ, диагноз или вид наблюдения"></div>' +
            '<div class="field"><label for="status">Статус</label><select id="status">' +
            '<option value="">Все</option>' +
            '<option value="in_treatment"' + (ui.status === 'in_treatment' ? ' selected' : '') + '>На лечении</option>' +
            '<option value="discharged"' + (ui.status === 'discharged' ? ' selected' : '') + '>Выписан</option>' +
            '</select></div></div>' + table + '</section></main>' + modalHtml() + extraModals();

        var search = document.getElementById('q');
        if (search && document.activeElement && document.activeElement.id === 'restore-q') {
            search.focus();
        }
    }

    function pager(page, bucket) {
        if (page.total === 0) return '';
        var current = ui.page;
        var mark = '';
        if (bucket === 'staff') {
            current = ui.staffPage;
            mark = ' data-pager="staff"';
        } else if (bucket === 'audit') {
            current = ui.auditPage;
            mark = ' data-pager="audit"';
        }
        var from = page.start + 1;
        var to = page.start + page.rows.length;
        var buttons = '';
        var start = Math.max(1, current - 2);
        var end = Math.min(page.pages, current + 2);
        if (start > 1) {
            buttons += '<button type="button" class="page-btn" data-page="1"' + mark + '>1</button>';
            if (start > 2) buttons += '<span class="pager-gap">…</span>';
        }
        for (var i = start; i <= end; i++) {
            buttons += '<button type="button" class="page-btn' + (i === current ? ' current' : '') + '" data-page="' + i + '"' + mark + '>' + i + '</button>';
        }
        if (end < page.pages) {
            if (end < page.pages - 1) buttons += '<span class="pager-gap">…</span>';
            buttons += '<button type="button" class="page-btn" data-page="' + page.pages + '"' + mark + '>' + page.pages + '</button>';
        }
        return '<div class="pager"><span class="muted">' + from + '–' + to + ' из ' + page.total + '</span>' +
            '<div class="pager-pages">' +
            '<button type="button" class="page-btn" data-page="prev"' + mark + (current <= 1 ? ' disabled' : '') + '>Назад</button>' +
            buttons +
            '<button type="button" class="page-btn" data-page="next"' + mark + (current >= page.pages ? ' disabled' : '') + '>Далее</button>' +
            '</div></div>';
    }

    function field(name, label, control, wide, hint) {
        var err = (ui.visitMode === 'add' ? ui.visitErrors[name] : ui.errors[name]) || '';
        var required = name === 'last_name' || name === 'first_name' || name === 'birth_date' ||
            (ui.visitMode === 'add' && (name === 'date' || name === 'icd'));
        return '<div class="field' + (wide ? ' span-2' : '') + '"><label for="' + name + '">' + label +
            (required ? ' <span class="req">*</span>' : '') +
            '</label>' + control +
            (hint ? '<span class="hint">' + esc(hint) + '</span>' : '') +
            (err ? '<span class="field-error">' + esc(err) + '</span>' : '') + '</div>';
    }

    function modalHtml() {
        if (!ui.modal) return '';
        var d = ui.draft || blankProfile();
        var gender = '<select id="gender" name="gender"><option value="">Не указан</option>' +
            '<option value="male"' + (d.gender === 'male' ? ' selected' : '') + '>Мужской</option>' +
            '<option value="female"' + (d.gender === 'female' ? ' selected' : '') + '>Женский</option></select>';
        var status = '<select id="status-field" name="status">' +
            '<option value="in_treatment"' + (d.status !== 'discharged' ? ' selected' : '') + '>На лечении</option>' +
            '<option value="discharged"' + (d.status === 'discharged' ? ' selected' : '') + '>Выписан</option></select>';
        var icdText = d.icdText != null && d.icdText !== '' ? d.icdText : (d.icd ? (icdLabel(d.icd) || d.icd) : '');
        var editing = ui.modal === 'edit';
        return '<div class="modal-back" data-layer="patient"><div class="modal modal-patient" role="dialog" aria-modal="true" aria-labelledby="add-title">' +
            '<h2 id="add-title">' + (editing ? 'Редактирование данных' : 'Новый пациент') + '</h2>' +
            '<form class="form-grid" data-form="patient" novalidate>' +
            '<div class="form-section span-2">Личные данные</div>' +
            field('last_name', 'Фамилия', '<input id="last_name" name="last_name" maxlength="' + LIMIT.name + '" value="' + esc(d.last_name) + '"' + (ui.errors.last_name ? ' class="invalid"' : '') + '>') +
            field('first_name', 'Имя', '<input id="first_name" name="first_name" maxlength="' + LIMIT.name + '" value="' + esc(d.first_name) + '"' + (ui.errors.first_name ? ' class="invalid"' : '') + '>') +
            field('middle_name', 'Отчество', '<input id="middle_name" name="middle_name" maxlength="' + LIMIT.name + '" value="' + esc(d.middle_name) + '"' + (ui.errors.middle_name ? ' class="invalid"' : '') + '>') +
            field('birth_date', 'Дата рождения', '<input id="birth_date" name="birth_date" type="date" max="' + todayISO() + '" value="' + esc(d.birth_date) + '"' + (ui.errors.birth_date ? ' class="invalid"' : '') + '>') +
            field('gender', 'Пол', gender) +
            field('passport', 'Паспортные данные', '<input id="passport" name="passport" maxlength="' + LIMIT.passport + '" value="' + esc(d.passport || '') + '"' + (ui.errors.passport ? ' class="invalid"' : '') + '>') +
            field('phones', 'Номера телефонов', '<input id="phones" name="phones" type="tel" maxlength="' + LIMIT.phone + '" value="' + esc(d.phones || '') + '" placeholder="+7 900 000-00-00"' + (ui.errors.phones ? ' class="invalid"' : '') + '>', true, 'Можно указать несколько номеров через запятую.') +
            field('marital_status', 'Семейное положение', choiceSelect('marital_status', 'marital_status', MARITAL, d.marital_status, 'Не указано')) +
            field('address_reg', 'Адрес регистрации', '<input id="address_reg" name="address_reg" maxlength="' + LIMIT.address + '" value="' + esc(d.address_reg || '') + '"' + (ui.errors.address_reg ? ' class="invalid"' : '') + '>', true) +
            field('address_live', 'Адрес проживания', '<input id="address_live" name="address_live" maxlength="' + LIMIT.address + '" value="' + esc(d.address_live || '') + '"' + (ui.errors.address_live ? ' class="invalid"' : '') + '>', true) +
            '<div class="form-section span-2">Медицинские данные</div>' +
            field('icd', 'Код МКБ-10', '<div class="combo"><input id="icd" data-code="' + esc(d.icd) + '" maxlength="' + LIMIT.icd + '" value="' + esc(icdText) + '" placeholder="Код или название" autocomplete="off"' + (ui.errors.icd ? ' class="invalid"' : '') + '><ul class="combo-list" id="icd-list" hidden></ul></div>', true, 'Начните вводить код или название и выберите строку из списка.') +
            field('diagnosis', 'Текст диагноза', '<textarea id="diagnosis" name="diagnosis" rows="3" maxlength="' + LIMIT.text + '"' + (ui.errors.diagnosis ? ' class="invalid"' : '') + '>' + esc(d.diagnosis || '') + '</textarea>', true, 'Полная формулировка. В таблице виден только короткий фрагмент.') +
            field('observation_type', 'Вид наблюдения', observeField(d.observation_type), false, 'Д, Д-1, Д-2, Д-3, Д-4, Д-5, АДН, АПНЛ или К.') +
            field('disability', 'Инвалидность', choiceSelect('disability', 'disability', DISABILITY, d.disability, 'Не указана')) +
            field('chronic_diseases', 'Хр. заболевания', '<textarea id="chronic_diseases" name="chronic_diseases" rows="2" maxlength="' + LIMIT.text + '"' + (ui.errors.chronic_diseases ? ' class="invalid"' : '') + '>' + esc(d.chronic_diseases || '') + '</textarea>', true) +
            field('date_admission', 'Дата взятия', '<input id="date_admission" name="date_admission" type="date" max="' + todayISO() + '" value="' + esc(d.date_admission || '') + '"' + (ui.errors.date_admission ? ' class="invalid"' : '') + '>', false, 'День, когда пациента взяли на наблюдение.') +
            field('date_discharge', 'Дата снятия', '<input id="date_discharge" name="date_discharge" type="date" max="' + todayISO() + '" value="' + esc(d.date_discharge || '') + '"' + (ui.errors.date_discharge ? ' class="invalid"' : '') + '>', false, 'Не раньше даты взятия. Если пациент ещё наблюдается, оставьте пустым.') +
            field('status-field', 'Статус', status) +
            '<div class="form-section span-2">Социальные данные</div>' +
            field('workplace', 'Место работы', '<input id="workplace" name="workplace" maxlength="' + LIMIT.workplace + '" value="' + esc(d.workplace || '') + '"' + (ui.errors.workplace ? ' class="invalid"' : '') + '>', true) +
            '<div class="modal-actions span-2"><button type="button" class="btn btn-ghost" data-action="close-modal">Отмена</button>' +
            '<button type="submit" class="btn">Сохранить</button></div></form></div></div>';
    }

    function observeField(current) {
        var value = normalizeObservation(current);
        var shown = value
            ? '<span class="badge badge-observe">' + esc(value) + '</span>'
            : '<span class="muted">Не указан</span>';
        return '<input type="hidden" id="observation_type" name="observation_type" value="' + esc(value) + '">' +
            '<button type="button" class="observe-field" data-action="observe-form" aria-haspopup="dialog">' +
            shown + '<span class="observe-hint">Выбрать</span></button>';
    }

    function observePlaqueHtml() {
        if (!ui.observeOpen) return '';
        var current = '';
        var who = 'Выберите вид наблюдения';
        if (ui.observeForm) {
            current = normalizeObservation(ui.draft && ui.draft.observation_type);
        } else {
            var patient = findPatient(ui.observeId);
            if (!patient) return '';
            current = normalizeObservation(patient.observation_type);
            who = fullName(patient);
        }
        var buttons = OBSERVATION.map(function (item) {
            return '<button type="button" class="observe-choice' + (item === current ? ' active' : '') + '" data-action="observe-set" data-value="' + esc(item) + '">' +
                '<span class="badge badge-observe">' + esc(item) + '</span></button>';
        }).join('');
        return '<div class="modal-back" data-layer="observe"><div class="modal observe-plaque" role="dialog" aria-modal="true" aria-labelledby="observe-title">' +
            '<h2 id="observe-title">Вид наблюдения</h2>' +
            '<p class="muted">' + esc(who) + '</p>' +
            '<div class="observe-grid">' + buttons +
            '<button type="button" class="observe-choice' + (!current ? ' active' : '') + '" data-action="observe-set" data-value="">Не указан</button>' +
            '</div>' +
            '<div class="modal-actions"><button type="button" class="btn btn-ghost" data-action="observe-close">Закрыть</button></div></div></div>';
    }

    function choiceSelect(id, name, options, current, emptyLabel) {
        var list = options.slice();
        if (current && list.indexOf(current) < 0) list.unshift(current);
        return '<select id="' + id + '" name="' + name + '"><option value="">' + esc(emptyLabel) + '</option>' +
            list.map(function (item) {
                return '<option value="' + esc(item) + '"' + (current === item ? ' selected' : '') + '>' + esc(item) + '</option>';
            }).join('') + '</select>';
    }

    /* --- Карточка --- */

    function renderCard() {
        var patient = findPatient(ui.patientId);
        if (!patient) {
            ui.screen = 'list';
            ui.patientId = null;
            renderList();
            toast('Карточка не найдена');
            return;
        }
        document.title = fullName(patient) + ' — Республиканская специализированная психиатрическая больница';
        var age = ageLabel(patient.birth_date);
        var badge = patient.status === 'discharged' ? 'badge-out' : 'badge-in';
        var statusLabel = STATUS[patient.status] || 'На лечении';
        var statusAction = patient.status === 'discharged' ? 'Вернуть на лечение' : 'Выписать';
        var known = icdByCode(patientIcd(patient));
        var code = patientIcd(patient);
        var icdLine = code
            ? '<code>' + esc(code) + '</code> ' + esc(known ? known.title : '')
            : '—';
        app.innerHTML = header() + '<main class="wrap">' + banner() + '<section class="panel card">' +
            '<div class="card-toolbar">' +
            '<button type="button" class="btn btn-ghost" data-action="back">Назад к списку</button>' +
            '<div class="card-actions">' +
            '<button type="button" class="btn btn-ghost" data-action="print-card">Печать карточки</button>' +
            '<button type="button" class="btn btn-ghost" data-action="edit">Редактировать данные</button>' +
            '<button type="button" class="btn" data-action="ask-status">' + statusAction + '</button>' +
            (isChief() ? '<button type="button" class="btn btn-danger" data-action="ask-delete">Удалить пациента</button>' : '') +
            '</div></div>' +
            '<p class="print-only">Республиканская специализированная психиатрическая больница · карточка на ' + formatDate(todayISO()) + '</p>' +
            '<h1 class="card-name">' + esc(fullName(patient)) + '</h1>' +
            '<p class="card-status"><span class="badge ' + badge + '">' + esc(statusLabel) + '</span></p>' +
            '<div class="card-blocks">' +
            '<section class="card-block"><h2>Личные данные</h2><dl class="facts">' +
            factDate('Дата рождения', patient.birth_date) +
            (age ? '<dt>Возраст</dt><dd>' + esc(age) + '</dd>' : '') +
            '<dt>Пол</dt><dd>' + esc(GENDER[patient.gender] || '—') + '</dd>' +
            fact('Паспорт', patient.passport) +
            fact('Адрес регистрации', patientReg(patient)) +
            fact('Адрес проживания', patient.address_live) +
            fact('Телефоны', patientPhones(patient)) +
            fact('Семейное положение', patient.marital_status) +
            '</dl></section>' +
            '<section class="card-block"><h2>Медицинские данные</h2><dl class="facts">' +
            '<dt>Код МКБ-10</dt><dd>' + icdLine + '</dd>' +
            fact('Диагноз', patient.diagnosis) +
            '<dt>Вид наблюдения</dt><dd>' + (normalizeObservation(patient.observation_type) ? '<span class="badge badge-observe">' + esc(normalizeObservation(patient.observation_type)) + '</span>' : '—') + '</dd>' +
            fact('Инвалидность', patient.disability) +
            fact('Хр. заболевания', patient.chronic_diseases) +
            factDate('Дата взятия', patient.date_admission) +
            factDate('Дата снятия', patient.date_discharge) +
            '<dt>Статус</dt><dd>' + esc(statusLabel) + '</dd>' +
            '</dl></section>' +
            '<section class="card-block"><h2>Социальные данные</h2><dl class="facts">' +
            fact('Место работы', patient.workplace) +
            '</dl></section></div>' + visitsSection(patient) + '</section></main>' +
            modalHtml() + confirmHtml(patient) + visitModal(patient) + extraModals();
    }

    function fact(label, value) {
        var text = clean(value);
        return '<dt>' + label + '</dt><dd>' + (text ? esc(text) : '—') + '</dd>';
    }

    function factDate(label, iso) {
        return '<dt>' + label + '</dt><dd>' + formatDate(iso) + '</dd>';
    }

    function visitsOf(patientId) {
        loadDB();
        return visitIndex[String(patientId)] || [];
    }

    function snippet(text) {
        var value = String(text || '').replace(/\s+/g, ' ').trim();
        if (!value) return '—';
        return value.length > 80 ? value.slice(0, 80) + '…' : value;
    }

    function visitsSection(patient) {
        var list = visitsOf(patient.id);
        var body = '';
        if (!list.length) {
            body = '<div class="empty empty-compact"><strong>У пациента еще нет записей о визитах</strong></div>';
        } else {
            body = '<div class="visit-scroll"><div class="table-wrap"><table class="table visits-table"><thead><tr>' +
                '<th>Дата</th><th>Код МКБ</th><th>Диагноз</th><th></th></tr></thead><tbody>' +
                list.map(function (v) {
                    var text = String(v.diagnosis || '').trim() ? v.diagnosis : v.notes;
                    return '<tr><td class="nowrap">' + formatDate(v.date) + '</td><td><code>' + esc(v.icd) + '</code></td>' +
                        '<td class="snippet">' + esc(snippet(text)) + '</td>' +
                        '<td class="right"><button type="button" class="btn-small" data-action="view-visit" data-id="' + esc(v.id) + '">Просмотреть</button></td></tr>';
                }).join('') +
                '</tbody></table></div></div>';
        }
        return '<section class="visits"><div class="visits-head"><h2>История визитов</h2>' +
            '<button type="button" class="btn" data-action="add-visit">Добавить визит</button></div>' + body + '</section>';
    }

    function findVisit(id) {
        return loadDB().visits.find(function (v) {
            return String(v.id) === String(id) && String(v.patient_id) === String(ui.patientId);
        }) || null;
    }

    function visitModal(patient) {
        if (!ui.visitMode || !patient) return '';
        if (ui.visitMode === 'add') return visitForm();
        var visit = findVisit(ui.visitId);
        if (!visit) return '';
        if (ui.visitMode === 'delete') {
            return '<div class="modal-back" data-layer="visit-delete"><div class="modal modal-narrow" role="dialog" aria-modal="true" aria-labelledby="del-visit-title">' +
                '<h2 id="del-visit-title">Удалить визит?</h2>' +
                '<p>Вы уверены, что хотите удалить запись?</p>' +
                '<div class="modal-actions"><button type="button" class="btn btn-ghost" data-action="cancel-delete-visit">Отмена</button>' +
                '<button type="button" class="btn btn-danger" data-action="delete-visit">Удалить</button></div></div></div>';
        }
        var known = icdByCode(visit.icd);
        return '<div class="modal-back" data-layer="visit-view"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="view-visit-title">' +
            '<h2 id="view-visit-title">Визит ' + formatDate(visit.date) + '</h2>' +
            '<dl class="facts visit-facts"><dt>Дата</dt><dd>' + formatDate(visit.date) + '</dd>' +
            '<dt>Код МКБ</dt><dd><code>' + esc(visit.icd) + '</code> ' + esc(known ? known.title : '') + '</dd>' +
            '<dt>Диагноз</dt><dd class="visit-text">' + esc(visit.diagnosis || '—') + '</dd>' +
            '<dt>Заметки</dt><dd class="visit-text">' + esc(visit.notes || '—') + '</dd></dl>' +
            '<div class="modal-actions">' +
            (isChief() ? '<button type="button" class="btn btn-danger" data-action="ask-delete-visit">Удалить визит</button>' : '') +
            '<button type="button" class="btn btn-ghost" data-action="close-visit">Закрыть</button></div></div></div>';
    }

    function visitForm() {
        var d = ui.visitDraft || { date: todayISO(), icd: '', icdText: '', diagnosis: '', notes: '' };
        var icdText = d.icdText != null && d.icdText !== '' ? d.icdText : (d.icd ? icdLabel(d.icd) : '');
        return '<div class="modal-back" data-layer="visit"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="visit-title">' +
            '<h2 id="visit-title">Новый визит</h2>' +
            '<form class="form-grid" data-form="visit" novalidate>' +
            field('date', 'Дата визита', '<input id="date" name="date" type="date" max="' + todayISO() + '" value="' + esc(d.date) + '"' + (ui.visitErrors.date ? ' class="invalid"' : '') + '>') +
            field('icd', 'Код МКБ', '<div class="combo"><input id="icd" data-code="' + esc(d.icd) + '" maxlength="' + LIMIT.icd + '" value="' + esc(icdText) + '" placeholder="Код или название" autocomplete="off"' + (ui.visitErrors.icd ? ' class="invalid"' : '') + '><ul class="combo-list" id="icd-list" hidden></ul></div>', true, 'Начните вводить код или название и выберите строку из списка.') +
            field('diagnosis', 'Диагноз', '<textarea id="diagnosis" name="diagnosis" rows="4" maxlength="' + LIMIT.text + '"' + (ui.visitErrors.diagnosis ? ' class="invalid"' : '') + '>' + esc(d.diagnosis) + '</textarea>', true) +
            field('notes', 'Заметки / Назначения', '<textarea id="notes" name="notes" rows="4" maxlength="' + LIMIT.text + '"' + (ui.visitErrors.notes ? ' class="invalid"' : '') + '>' + esc(d.notes) + '</textarea>', true) +
            '<div class="modal-actions span-2"><button type="button" class="btn btn-ghost" data-action="close-visit">Отмена</button>' +
            '<button type="submit" class="btn">Сохранить</button></div></form></div></div>';
    }

    function confirmHtml(patient) {
        if (!ui.confirm || !patient) return '';
        if (ui.confirm === 'delete') {
            var hasVisits = visitsOf(patient.id).length > 0;
            var warning = hasVisits
                ? 'ВНИМАНИЕ! У этого пациента есть история визитов. Вы уверены, что хотите его удалить? Данные будут потеряны безвозвратно.'
                : 'Удалить пациента «' + fullName(patient) + '»? Карточка будет удалена.';
            return '<div class="modal-back" data-layer="status"><div class="modal modal-narrow" role="dialog" aria-modal="true" aria-labelledby="confirm-title">' +
                '<h2 id="confirm-title">Удалить пациента?</h2>' +
                '<p>' + esc(warning) + '</p>' +
                '<div class="modal-actions"><button type="button" class="btn btn-ghost" data-action="cancel-status">Отмена</button>' +
                '<button type="button" class="btn btn-danger" data-action="delete-patient">Удалить</button></div></div></div>';
        }
        var discharge = ui.confirm === 'discharge';
        var title = discharge ? 'Выписать пациента?' : 'Вернуть на лечение?';
        var text = discharge
            ? 'Статус «' + fullName(patient) + '» изменится на «Выписан».'
            : 'Статус «' + fullName(patient) + '» изменится на «На лечении».';
        var yes = discharge ? 'Выписать' : 'Вернуть';
        return '<div class="modal-back" data-layer="status"><div class="modal modal-narrow" role="dialog" aria-modal="true" aria-labelledby="confirm-title">' +
            '<h2 id="confirm-title">' + esc(title) + '</h2>' +
            '<p>' + esc(text) + '</p>' +
            '<div class="modal-actions"><button type="button" class="btn btn-ghost" data-action="cancel-status">Отмена</button>' +
            '<button type="button" class="btn" data-action="apply-status">' + yes + '</button></div></div></div>';
    }

    function emptyPatientDraft() {
        return blankProfile();
    }

    function emptyVisitDraft() {
        return { date: todayISO(), icd: '', icdText: '', diagnosis: '', notes: '' };
    }

    function differs(a, b, keys) {
        return keys.some(function (key) {
            return String((a && a[key]) || '') !== String((b && b[key]) || '');
        });
    }

    function patientFromForm(form) {
        var values = readForm(form);
        var icdInput = form.querySelector('#icd');
        var snap = blankProfile();
        snap.last_name = clean(values.last_name);
        snap.first_name = clean(values.first_name);
        snap.middle_name = clean(values.middle_name);
        snap.birth_date = values.birth_date || '';
        snap.gender = values.gender || '';
        snap.passport = clean(values.passport);
        snap.phones = clean(values.phones);
        snap.address_reg = clean(values.address_reg);
        snap.address_live = clean(values.address_live);
        snap.marital_status = values.marital_status || '';
        snap.icd = icdInput ? (icdInput.getAttribute('data-code') || '') : '';
        snap.icdText = icdInput ? icdInput.value.trim() : '';
        snap.diagnosis = clean(values.diagnosis);
        snap.observation_type = normalizeObservation(values.observation_type);
        snap.disability = values.disability || '';
        snap.chronic_diseases = clean(values.chronic_diseases);
        snap.date_admission = values.date_admission || '';
        snap.date_discharge = values.date_discharge || '';
        snap.workplace = clean(values.workplace);
        snap.status = values.status === 'discharged' ? 'discharged' : 'in_treatment';
        return snap;
    }

    function visitFromForm(form) {
        var values = readForm(form);
        var icdInput = form.querySelector('#icd');
        return {
            date: values.date || '',
            icd: icdInput ? (icdInput.getAttribute('data-code') || '') : '',
            icdText: icdInput ? icdInput.value.trim() : '',
            diagnosis: String(values.diagnosis || '').trim(),
            notes: String(values.notes || '').trim()
        };
    }

    function capturePatient() {
        var form = document.querySelector('[data-form="patient"]');
        if (!form) return false;
        ui.draft = patientFromForm(form);
        return true;
    }

    function captureVisit() {
        var form = document.querySelector('[data-form="visit"]');
        if (!form) return false;
        ui.visitDraft = visitFromForm(form);
        return true;
    }

    function formDirty(kind) {
        if (kind === 'patient') {
            return differs(ui.formBase, ui.draft, PROFILE_KEYS.concat(['icdText', 'status']));
        }
        if (kind === 'staff') {
            return differs(ui.staffBase, ui.staffDraft, ['last_name', 'first_name', 'middle_name', 'position', 'phone']);
        }
        return differs(ui.visitBase, ui.visitDraft, ['date', 'icd', 'icdText', 'diagnosis', 'notes']);
    }

    function askClose(kind) {
        var captured = kind === 'patient' ? capturePatient() : kind === 'staff' ? captureStaff() : captureVisit();
        if (!captured || !formDirty(kind)) {
            if (kind === 'patient') closeModal();
            else if (kind === 'staff') closeStaffModal();
            else closeVisit();
            return;
        }
        ui.discard = kind;
        render();
    }

    function discardHtml() {
        if (!ui.discard) return '';
        return '<div class="modal-back" data-layer="discard"><div class="modal modal-narrow" role="dialog" aria-modal="true" aria-labelledby="discard-title">' +
            '<h2 id="discard-title">Закрыть форму?</h2>' +
            '<p>Вы уверены, что хотите закрыть форму? Введенные данные не сохранятся.</p>' +
            '<div class="modal-actions"><button type="button" class="btn btn-ghost" data-action="keep-form">Вернуться</button>' +
            '<button type="button" class="btn btn-danger" data-action="discard-form">Закрыть</button></div></div></div>';
    }

    function settingsHtml() {
        if (ui.dataMode !== 'settings' && ui.dataMode !== 'import') return '';
        var db = loadDB();
        return '<div class="modal-back" data-layer="settings"><div class="modal modal-narrow" role="dialog" aria-modal="true" aria-labelledby="settings-title">' +
            '<h2 id="settings-title">Управление данными</h2>' +
            '<p class="data-note">Сейчас в базе: ' + db.patients.length + ' ' +
            plural(db.patients.length, 'пациент', 'пациента', 'пациентов') + ', ' +
            db.visits.length + ' ' + plural(db.visits.length, 'визит', 'визита', 'визитов') + ', ' +
            (db.staff || []).length + ' ' + plural((db.staff || []).length, 'сотрудник', 'сотрудника', 'сотрудников') + '.</p>' +
            (ui.importError ? '<p class="login-error" role="alert">' + esc(ui.importError) + '</p>' : '') +
            '<div class="data-actions">' +
            '<button type="button" class="btn" data-action="backup">Скачать резервную копию</button>' +
            '<button type="button" class="btn btn-ghost" data-action="pick-backup">Загрузить базу из файла</button></div>' +
            '<div class="modal-actions"><button type="button" class="btn btn-ghost" data-action="close-settings">Закрыть</button></div></div></div>';
    }

    function importHtml() {
        if (ui.dataMode !== 'import' || !pendingImport) return '';
        return '<div class="modal-back" data-layer="import"><div class="modal modal-narrow" role="dialog" aria-modal="true" aria-labelledby="import-title">' +
            '<h2 id="import-title">Заменить данные?</h2>' +
            '<p>Текущие данные будут заменены. В файле: ' + pendingImport.patients.length + ' ' +
            plural(pendingImport.patients.length, 'пациент', 'пациента', 'пациентов') + ', ' +
            pendingImport.visits.length + ' ' + plural(pendingImport.visits.length, 'визит', 'визита', 'визитов') + ' и ' +
            (pendingImport.staff || []).length + ' ' + plural((pendingImport.staff || []).length, 'сотрудник', 'сотрудника', 'сотрудников') + '.</p>' +
            '<div class="modal-actions"><button type="button" class="btn btn-ghost" data-action="cancel-import">Отмена</button>' +
            '<button type="button" class="btn" data-action="apply-import">Загрузить</button></div></div></div>';
    }

    function resetHtml() {
        if (!ui.resetAsk) return '';
        return '<div class="modal-back" data-layer="reset"><div class="modal modal-narrow" role="dialog" aria-modal="true" aria-labelledby="reset-title">' +
            '<h2 id="reset-title">Начать с пустой базы?</h2>' +
            '<p>Повреждённая запись будет стёрта. Пациенты из неё не восстановятся. Если есть файл копии, загрузите его через «Настройки».</p>' +
            '<div class="modal-actions"><button type="button" class="btn btn-ghost" data-action="cancel-reset">Отмена</button>' +
            '<button type="button" class="btn btn-danger" data-action="apply-reset">Очистить</button></div></div></div>';
    }

    function helpHtml() {
        if (!ui.help) return '';
        return '<div class="modal-back" data-layer="help"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="help-title">' +
            '<h2 id="help-title">Помощь</h2>' +
            '<div class="help-block"><h3>Как добавить пациента</h3>' +
            '<p>Нажмите «Добавить пациента». Заполните фамилию, имя и дату рождения. Вид наблюдения выбирается плашкой: Д, Д-1, Д-2, Д-3, Д-4, Д-5, АДН, АПНЛ или К. Дата взятия — день постановки на наблюдение. Нажмите «Сохранить».</p></div>' +
            '<div class="help-block"><h3>Как добавить сотрудника</h3>' +
            '<p>Откройте раздел «Сотрудники». Нажмите «Добавить сотрудника». Укажите фамилию, имя и должность. Нажмите «Сохранить».</p></div>' +
            '<div class="help-block"><h3>Как внести прием (визит)</h3>' +
            '<p>Откройте карточку пациента. Нажмите «Добавить визит». Укажите дату, код МКБ и диагноз. Нажмите «Сохранить».</p></div>' +
            '<div class="help-block"><h3>Как распечатать карточку</h3>' +
            '<p>Откройте карточку и нажмите «Печать карточки». В окне печати можно отправить лист на принтер или сохранить PDF. Кнопки на бумагу не попадают.</p></div>' +
            '<div class="help-block"><h3>Как выбрать код МКБ</h3>' +
            '<p>В поле кода начните вводить букву F, цифры или слово из названия. Нажмите нужную строку. Код, которого нет в списке, карточка не сохранит.</p></div>' +
            '<div class="help-block"><h3>Как выписать</h3>' +
            '<p>В карточке пациента нажмите «Выписать» и подтвердите. Если человек снова наблюдается, нажмите «Вернуть на лечение».</p></div>' +
            '<div class="help-block"><h3>Как сделать резервную копию</h3>' +
            '<p>Нажмите «Настройки», затем «Скачать резервную копию». Сохраните файл на флешку. Если копии нет или ей больше 7 дней, программа покажет напоминание.</p>' +
            '<p class="help-warn">Делайте копию раз в неделю!</p></div>' +
            '<div class="help-block"><h3>Как перенести на другой компьютер</h3>' +
            '<p>Скопируйте всю папку программы на флешку и вставьте её на новый компьютер. Откройте index.html. В «Настройках» нажмите «Загрузить базу из файла» и выберите сохранённую копию.</p></div>' +
            '<div class="help-block"><h3>Кто что может менять</h3>' +
            '<p>Главный администратор добавляет, меняет и удаляет карточки и визиты. Он же открывает «Журнал действий». Администратор 1 и Администратор 2 добавляют и меняют карточки и вносят визиты. Удалять записи они не могут.</p></div>' +
            '<div class="modal-actions"><button type="button" class="btn" data-action="close-help">Закрыть</button></div></div></div>';
    }

    function extraModals() {
        return discardHtml() + settingsHtml() + importHtml() + resetHtml() + helpHtml() + observePlaqueHtml();
    }

    /* --- Сотрудники --- */

    function findStaff(id) {
        loadDB();
        return staffIndex[String(id)] || null;
    }

    function emptyStaffDraft() {
        return { last_name: '', first_name: '', middle_name: '', position: '', phone: '' };
    }

    function staffFromForm(form) {
        var values = readForm(form);
        return {
            last_name: clean(values.last_name),
            first_name: clean(values.first_name),
            middle_name: clean(values.middle_name),
            position: clean(values.position),
            phone: String(values.phone || '').trim()
        };
    }

    function captureStaff() {
        var form = document.querySelector('[data-form="staff"]');
        if (!form) return false;
        ui.staffDraft = staffFromForm(form);
        return true;
    }

    function filteredStaff() {
        var q = ui.staffQuery.trim().toLowerCase();
        return (loadDB().staff || []).filter(function (person) {
            if (!isRecord(person)) return false;
            if (!q) return true;
            var name = (fullName(person) + ' ' + (person.position || '')).toLowerCase();
            return q.split(/\s+/).filter(Boolean).every(function (token) {
                return name.indexOf(token) !== -1;
            });
        }).sort(function (a, b) {
            return fullName(a).localeCompare(fullName(b), 'ru');
        });
    }

    function staffPageOf(list) {
        var pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
        if (ui.staffPage > pages) ui.staffPage = pages;
        if (ui.staffPage < 1) ui.staffPage = 1;
        var start = (ui.staffPage - 1) * PAGE_SIZE;
        return { rows: list.slice(start, start + PAGE_SIZE), total: list.length, pages: pages, start: start };
    }

    function staffField(name, label, control, required) {
        var err = ui.staffErrors[name] || '';
        return '<div class="field"><label for="staff-' + name + '">' + label +
            (required ? ' <span class="req">*</span>' : '') +
            '</label>' + control + (err ? '<span class="field-error">' + esc(err) + '</span>' : '') + '</div>';
    }

    function staffModalHtml() {
        if (!ui.staffModal && !ui.staffConfirm) return '';
        var html = '';
        if (ui.staffModal) {
            var d = ui.staffDraft || emptyStaffDraft();
            var editing = ui.staffModal === 'edit';
            html += '<div class="modal-back" data-layer="staff"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="staff-title">' +
                '<h2 id="staff-title">' + (editing ? 'Редактирование сотрудника' : 'Новый сотрудник') + '</h2>' +
                '<form class="form-grid" data-form="staff" novalidate>' +
                staffField('last_name', 'Фамилия', '<input id="staff-last_name" name="last_name" maxlength="' + LIMIT.name + '" value="' + esc(d.last_name) + '"' + (ui.staffErrors.last_name ? ' class="invalid"' : '') + '>', true) +
                staffField('first_name', 'Имя', '<input id="staff-first_name" name="first_name" maxlength="' + LIMIT.name + '" value="' + esc(d.first_name) + '"' + (ui.staffErrors.first_name ? ' class="invalid"' : '') + '>', true) +
                staffField('middle_name', 'Отчество', '<input id="staff-middle_name" name="middle_name" maxlength="' + LIMIT.name + '" value="' + esc(d.middle_name) + '"' + (ui.staffErrors.middle_name ? ' class="invalid"' : '') + '>', false) +
                staffField('position', 'Должность', '<input id="staff-position" name="position" maxlength="' + LIMIT.name + '" value="' + esc(d.position) + '" placeholder="Врач-психиатр"' + (ui.staffErrors.position ? ' class="invalid"' : '') + '>', true) +
                staffField('phone', 'Телефон', '<input id="staff-phone" name="phone" type="tel" maxlength="' + LIMIT.phone + '" value="' + esc(d.phone) + '" placeholder="+7 900 000-00-00"' + (ui.staffErrors.phone ? ' class="invalid"' : '') + '>', false) +
                '<div class="modal-actions span-2"><button type="button" class="btn btn-ghost" data-action="close-staff">Отмена</button>' +
                '<button type="submit" class="btn">Сохранить</button></div></form></div></div>';
        }
        if (ui.staffConfirm) {
            var person = findStaff(ui.staffId);
            var name = person ? fullName(person) : 'сотрудника';
            html += '<div class="modal-back" data-layer="staff-delete"><div class="modal modal-narrow" role="dialog" aria-modal="true" aria-labelledby="staff-del-title">' +
                '<h2 id="staff-del-title">Удалить сотрудника?</h2>' +
                '<p>Удалить сотрудника «' + esc(name) + '»? Карточка будет удалена.</p>' +
                '<div class="modal-actions"><button type="button" class="btn btn-ghost" data-action="cancel-delete-staff">Отмена</button>' +
                '<button type="button" class="btn btn-danger" data-action="delete-staff">Удалить</button></div></div></div>';
        }
        return html;
    }

    function renderStaff() {
        document.title = 'Сотрудники — Республиканская специализированная психиатрическая больница';
        var all = loadDB().staff || [];
        var list = filteredStaff();
        var page = staffPageOf(list);
        var table = '';
        if (!all.length) {
            table = '<div class="empty"><strong>Нет добавленных сотрудников. Нажмите «Добавить»</strong></div>';
        } else if (!list.length) {
            table = '<div class="empty"><strong>Никого не найдено</strong>Измените поиск</div>';
        } else {
            var body = page.rows.map(function (person) {
                return '<tr><td>' + esc(fullName(person)) + '</td>' +
                    '<td>' + esc(person.position || '—') + '</td>' +
                    '<td>' + esc(person.phone || '—') + '</td>' +
                    '<td class="right"><button type="button" class="btn-small" data-action="edit-staff" data-id="' + esc(person.id) + '">Изменить</button> ' +
                    '<button type="button" class="btn-small" data-action="ask-delete-staff" data-id="' + esc(person.id) + '">Удалить</button></td></tr>';
            }).join('');
            table = '<div class="table-wrap"><table class="table"><thead><tr>' +
                '<th>ФИО</th><th>Должность</th><th>Телефон</th><th>Действия</th>' +
                '</tr></thead><tbody>' + body + '</tbody></table></div>' + pager(page, 'staff');
        }
        app.innerHTML = header() + '<main class="wrap">' + banner() + '<section class="panel">' +
            '<div class="page-head"><h1>Сотрудники</h1>' +
            '<button type="button" class="btn" data-action="add-staff">Добавить сотрудника</button></div>' +
            '<div class="toolbar"><div class="field grow"><label for="staff-q">Поиск</label>' +
            '<input id="staff-q" type="search" maxlength="80" value="' + esc(ui.staffQuery) + '" placeholder="ФИО или должность"></div></div>' +
            table + '</section></main>' + staffModalHtml() + extraModals();
    }

    function clearStaffForm() {
        ui.staffModal = false;
        ui.staffDraft = null;
        ui.staffErrors = {};
        ui.staffBase = null;
        if (ui.discard === 'staff') ui.discard = '';
    }

    function closeStaffModal() {
        clearStaffForm();
        render();
    }

    function openStaff() {
        ui.screen = 'staff';
        ui.modal = false;
        ui.confirm = '';
        ui.draft = null;
        ui.errors = {};
        clearVisit();
        clearStaffForm();
        ui.staffConfirm = false;
        render();
    }

    function openAddStaff() {
        ui.staffModal = 'add';
        ui.staffConfirm = false;
        ui.staffId = null;
        ui.staffDraft = emptyStaffDraft();
        ui.staffBase = emptyStaffDraft();
        ui.staffErrors = {};
        ui.discard = '';
        render();
        var last = document.getElementById('staff-last_name');
        if (last) last.focus();
    }

    function openEditStaff(id) {
        var person = findStaff(id);
        if (!person) {
            toast('Сотрудник не найден');
            return;
        }
        var draft = {
            last_name: person.last_name || '',
            first_name: person.first_name || '',
            middle_name: person.middle_name || '',
            position: person.position || '',
            phone: person.phone || ''
        };
        ui.staffId = person.id;
        ui.staffModal = 'edit';
        ui.staffConfirm = false;
        ui.staffDraft = draft;
        ui.staffBase = {
            last_name: clean(draft.last_name),
            first_name: clean(draft.first_name),
            middle_name: clean(draft.middle_name),
            position: clean(draft.position),
            phone: String(draft.phone || '').trim()
        };
        ui.staffErrors = {};
        ui.discard = '';
        render();
        var last = document.getElementById('staff-last_name');
        if (last) last.focus();
    }

    function validateStaff(values) {
        var errors = {};
        if (!values.last_name) errors.last_name = 'Укажите фамилию.';
        else if (values.last_name.length > LIMIT.name) errors.last_name = 'Фамилия слишком длинная.';
        if (!values.first_name) errors.first_name = 'Укажите имя.';
        else if (values.first_name.length > LIMIT.name) errors.first_name = 'Имя слишком длинное.';
        if (values.middle_name.length > LIMIT.name) errors.middle_name = 'Отчество слишком длинное.';
        if (!values.position) errors.position = 'Укажите должность.';
        else if (values.position.length > LIMIT.name) errors.position = 'Должность слишком длинная.';
        if (values.phone.length > LIMIT.phone) errors.phone = 'Телефон слишком длинный.';
        return errors;
    }

    function saveStaff(form) {
        if (!armSave(form)) return;
        var values = staffFromForm(form);
        var errors = validateStaff(values);
        if (Object.keys(errors).length) {
            ui.saving = false;
            ui.staffErrors = errors;
            ui.staffDraft = values;
            render();
            var bad = document.querySelector('.invalid');
            if (bad) bad.focus();
            return;
        }
        var db = loadDB();
        db.staff = db.staff || [];
        if (ui.staffModal === 'edit') {
            var index = db.staff.findIndex(function (person) { return String(person.id) === String(ui.staffId); });
            if (index < 0) {
                ui.saving = false;
                toast('Сотрудник не найден');
                closeStaffModal();
                return;
            }
            values.id = db.staff[index].id;
            db.staff[index] = values;
            pushAudit(db, 'update', 'Изменил данные сотрудника ' + quotedName(values) + '.');
            if (!saveDB(db)) {
                ui.saving = false;
                var again = document.querySelector('[data-form="staff"] button[type="submit"]');
                if (again) { again.disabled = false; again.textContent = 'Сохранить'; }
                return;
            }
            clearStaffForm();
            render();
            ui.saving = false;
            toast('Данные сотрудника обновлены');
            return;
        }
        values.id = nextId();
        db.staff.push(values);
        pushAudit(db, 'create', 'Создал сотрудника ' + quotedName(values) + '.');
        if (!saveDB(db)) {
            ui.saving = false;
            var againAdd = document.querySelector('[data-form="staff"] button[type="submit"]');
            if (againAdd) { againAdd.disabled = false; againAdd.textContent = 'Сохранить'; }
            return;
        }
        clearStaffForm();
        ui.staffPage = 1;
        render();
        ui.saving = false;
        toast('Сотрудник добавлен');
    }

    function askDeleteStaff(id) {
        if (!findStaff(id)) {
            toast('Сотрудник не найден');
            return;
        }
        ui.staffId = id;
        ui.staffConfirm = true;
        clearStaffForm();
        render();
    }

    function deleteStaff() {
        var db = loadDB();
        var id = String(ui.staffId);
        var person = (db.staff || []).find(function (item) { return String(item.id) === id; });
        var before = (db.staff || []).length;
        db.staff = (db.staff || []).filter(function (item) { return String(item.id) !== id; });
        if (db.staff.length === before) {
            ui.staffConfirm = false;
            toast('Сотрудник не найден');
            render();
            return;
        }
        if (person) pushAudit(db, 'delete', 'Удалил сотрудника ' + quotedName(person) + '.');
        if (!saveDB(db)) {
            ui.staffConfirm = false;
            render();
            return;
        }
        ui.staffConfirm = false;
        ui.staffId = null;
        render();
        toast('Сотрудник удален');
    }

    function auditList() {
        return (loadDB().audit_logs || []).slice().sort(function (a, b) {
            if (a.at === b.at) return Number(b.id) - Number(a.id);
            return a.at < b.at ? 1 : -1;
        });
    }

    function auditPageOf(list) {
        var pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
        if (ui.auditPage > pages) ui.auditPage = pages;
        if (ui.auditPage < 1) ui.auditPage = 1;
        var start = (ui.auditPage - 1) * PAGE_SIZE;
        return { rows: list.slice(start, start + PAGE_SIZE), total: list.length, pages: pages, start: start };
    }

    function auditConfirmHtml() {
        if (!ui.auditConfirm) return '';
        return '<div class="modal-back" data-layer="audit-clear"><div class="modal modal-narrow" role="dialog" aria-modal="true" aria-labelledby="audit-clear-title">' +
            '<h2 id="audit-clear-title">Очистить журнал?</h2>' +
            '<p>Сначала скачайте журнал. Очистить его можно только после сохранения файла. В журнале останется отметка об очистке.</p>' +
            '<div class="modal-actions"><button type="button" class="btn btn-ghost" data-action="cancel-clear-audit">Отмена</button>' +
            '<button type="button" class="btn" data-action="download-audit">Скачать журнал</button>' +
            '<button type="button" class="btn btn-danger" data-action="clear-audit"' + (ui.auditExportMark && ui.auditExportMark === auditMark() ? '' : ' disabled') + '>Очистить</button></div></div></div>';
    }

    function renderAudit() {
        if (!isChief()) {
            ui.screen = 'list';
            ui.auditConfirm = false;
            renderList();
            denyAccess();
            return;
        }
        document.title = 'Журнал действий — Республиканская специализированная психиатрическая больница';
        var list = auditList();
        var page = auditPageOf(list);
        var table = '';
        if (!list.length) {
            table = '<div class="empty"><strong>Журнал пуст</strong>Здесь появятся записи о действиях</div>';
        } else {
            var body = page.rows.map(function (row) {
                var kind = row.kind === 'create' || row.kind === 'delete' ? row.kind : 'update';
                return '<tr class="audit-row audit-' + kind + '"><td class="audit-time">' + esc(formatStamp(row.at)) + '</td>' +
                    '<td>' + esc(row.roleTitle || '—') + '</td>' +
                    '<td class="audit-action">' + esc(row.text || '—') + '</td></tr>';
            }).join('');
            table = '<div class="table-wrap"><table class="table audit-table"><thead><tr>' +
                '<th>Дата и время</th><th>Кто</th><th>Что сделал</th></tr></thead><tbody>' + body +
                '</tbody></table></div>' + pager(page, 'audit');
        }
        app.innerHTML = header() + '<main class="wrap">' + banner() + '<section class="panel">' +
            '<div class="page-head"><h1>Журнал действий</h1><div class="card-actions">' +
            '<button type="button" class="btn btn-ghost" data-action="download-audit">Скачать журнал</button>' +
            '<button type="button" class="btn btn-danger" data-action="ask-clear-audit">Очистить журнал</button></div></div>' +
            '<p class="report-note">Новые записи стоят сверху. Удаления отмечены красным, новые карточки — зеленым, изменения — синим.</p>' +
            table + '</section></main>' + auditConfirmHtml() + extraModals();
    }

    function openAudit() {
        if (!isChief()) {
            denyAccess();
            if (ui.screen === 'audit') ui.screen = 'list';
            render();
            return;
        }
        ui.screen = 'audit';
        ui.modal = false;
        ui.confirm = '';
        ui.draft = null;
        ui.errors = {};
        clearVisit();
        clearStaffForm();
        ui.staffConfirm = false;
        ui.auditConfirm = false;
        render();
    }

    function auditMark() {
        var logs = loadDB().audit_logs || [];
        var last = logs.length ? logs[logs.length - 1] : null;
        return logs.length + ':' + (last ? String(last.id) : '');
    }

    function downloadAudit() {
        if (!isChief()) {
            denyAccess();
            return;
        }
        var payload = { app: 'psych_audit', savedAt: todayISO(), audit_logs: auditList() };
        var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
        var link = document.createElement('a');
        var url = URL.createObjectURL(blob);
        link.href = url;
        link.download = 'audit_psych_' + todayISO() + '.json';
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
        ui.auditExportMark = auditMark();
        render();
        toast('Журнал сохранён в файл');
    }

    function clearAudit() {
        if (!isChief()) {
            ui.auditConfirm = false;
            denyAccess();
            render();
            return;
        }
        if (!ui.auditExportMark || ui.auditExportMark !== auditMark()) {
            toast('Сначала скачайте журнал', 'error');
            return;
        }
        var db = loadDB();
        db.audit_logs = [];
        pushAudit(db, 'update', 'Очистил журнал действий.');
        if (!saveDB(db)) {
            ui.auditConfirm = false;
            render();
            return;
        }
        ui.auditConfirm = false;
        ui.auditExportMark = '';
        ui.auditPage = 1;
        render();
        toast('Журнал очищен');
    }

    function render() {
        if (!isAuthed()) renderLogin();
        else if (ui.screen === 'card') renderCard();
        else if (ui.screen === 'reports') renderReports();
        else if (ui.screen === 'staff') renderStaff();
        else if (ui.screen === 'audit') renderAudit();
        else renderList();
    }

    /* --- Отчёты --- */

    function emptyRow(code, title) {
        return { code: code, title: title, total: 0, inTreatment: 0, discharged: 0 };
    }

    function reportRows() {
        var bucket = {};
        function bump(code, title, status) {
            if (!bucket[code]) bucket[code] = emptyRow(code, title);
            bucket[code].total += 1;
            if (status === 'discharged') bucket[code].discharged += 1;
            else bucket[code].inTreatment += 1;
        }
        loadDB().patients.forEach(function (p) {
            if (!isRecord(p)) return;
            if (!p.icd) {
                bump('—', 'Без кода', p.status);
                return;
            }
            var known = icdByCode(p.icd);
            bump(p.icd, known ? known.title : 'Нет в справочнике', p.status);
        });
        var chosen = ui.reportCode ? icdByCode(ui.reportCode) : null;
        var codes = ui.reportCode
            ? [chosen || { code: ui.reportCode, title: bucket[ui.reportCode] ? bucket[ui.reportCode].title : 'Нет в справочнике' }]
            : ICD.slice();
        var rows = codes.map(function (item) {
            return bucket[item.code] || emptyRow(item.code, item.title);
        });
        if (ui.reportCode) return rows;
        Object.keys(bucket).sort().forEach(function (code) {
            if (code === '—' || icdByCode(code)) return;
            rows.push(bucket[code]);
        });
        if (bucket['—']) rows.push(bucket['—']);
        return rows;
    }

    function reportTotals(rows) {
        return rows.reduce(function (sum, row) {
            sum.total += row.total;
            sum.inTreatment += row.inTreatment;
            sum.discharged += row.discharged;
            return sum;
        }, { total: 0, inTreatment: 0, discharged: 0 });
    }

    function renderReports() {
        document.title = 'Отчеты — Республиканская специализированная психиатрическая больница';
        var rows = reportRows();
        var totals = reportTotals(rows);
        var options = '<option value="">Все</option>' + ICD.map(function (item) {
            return '<option value="' + esc(item.code) + '"' + (ui.reportPick === item.code ? ' selected' : '') + '>' +
                esc(item.code + ' — ' + item.title) + '</option>';
        }).join('');
        var body = rows.map(function (row) {
            return '<tr><td><code>' + esc(row.code) + '</code></td><td>' + esc(row.title) + '</td>' +
                '<td class="num">' + row.total + '</td><td class="num">' + row.inTreatment + '</td><td class="num">' + row.discharged + '</td></tr>';
        }).join('');
        app.innerHTML = header() + '<main class="wrap">' + banner() + '<section class="panel">' +
            '<div class="page-head"><h1>Отчеты</h1>' +
            '<button type="button" class="btn" data-action="pdf"' + (ui.pdfBusy ? ' disabled' : '') + '>' +
            (ui.pdfBusy ? 'Готовим PDF…' : 'Скачать PDF') + '</button></div>' +
            '<p class="report-note">' + (ui.reportCode
                ? 'Показан код ' + esc(ui.reportCode) + '. Пациентов с этим кодом: ' + totals.total + '.'
                : 'Показаны все коды. Пациентов в базе: ' + loadDB().patients.length + '.') + '</p>' +
            '<div class="toolbar">' +
            '<div class="field grow"><label for="report-code">Код МКБ</label><select id="report-code">' + options + '</select></div>' +
            '<div class="field"><label class="ghost-label">Сформировать</label>' +
            '<button type="button" class="btn" data-action="build-report">Сформировать отчет</button></div></div>' +
            '<div class="table-wrap"><table class="table report-table"><thead><tr>' +
            '<th>Код МКБ</th><th>Название заболевания</th><th class="num">Всего пациентов</th>' +
            '<th class="num">Из них на лечении</th><th class="num">Из них выписано</th></tr></thead><tbody>' + body +
            '</tbody><tfoot><tr><td colspan="2">Итого</td><td class="num">' + totals.total + '</td>' +
            '<td class="num">' + totals.inTreatment + '</td><td class="num">' + totals.discharged + '</td></tr></tfoot></table></div>' +
            '</section></main>' + extraModals();
    }

    function openReports() {
        ui.screen = 'reports';
        ui.modal = false;
        ui.confirm = '';
        ui.draft = null;
        ui.errors = {};
        clearVisit();
        clearStaffForm();
        ui.staffConfirm = false;
        ui.auditConfirm = false;
        render();
    }

    function buildReport() {
        var select = document.getElementById('report-code');
        ui.reportPick = select ? select.value : '';
        ui.reportCode = ui.reportPick;
        render();
    }

    function fileDate() {
        var parts = todayISO().split('-');
        return parts[2] + '-' + parts[1] + '-' + parts[0];
    }

    function pdfLibrary() {
        if (typeof window.html2pdf === 'function') return window.html2pdf;
        if (typeof module !== 'undefined' && typeof module.exports === 'function') return module.exports;
        if (typeof exports !== 'undefined' && typeof exports.html2pdf === 'function') return exports.html2pdf;
        return null;
    }

    function ensurePdf() {
        return new Promise(function (resolve, reject) {
            var ready = pdfLibrary();
            if (ready) {
                window.html2pdf = ready;
                resolve(ready);
                return;
            }
            var script = document.createElement('script');
            script.src = 'vendor/html2pdf.bundle.min.js';
            script.onload = function () {
                var lib = pdfLibrary();
                if (!lib) {
                    reject();
                    return;
                }
                window.html2pdf = lib;
                resolve(lib);
            };
            script.onerror = function () { reject(); };
            document.head.appendChild(script);
        });
    }

    function reportSheet(rows) {
        var totals = reportTotals(rows);
        var sheet = document.createElement('div');
        sheet.style.cssText = 'position:fixed;left:0;top:0;width:740px;padding:24px;background:#ffffff;color:#1c2430;font-family:Segoe UI,system-ui,Arial,sans-serif;z-index:70;';
        var body = rows.map(function (row) {
            return '<tr><td style="padding:6px 8px;border-bottom:1px solid #d5dbe3;">' + esc(row.code) + '</td>' +
                '<td style="padding:6px 8px;border-bottom:1px solid #d5dbe3;">' + esc(row.title) + '</td>' +
                '<td style="padding:6px 8px;border-bottom:1px solid #d5dbe3;text-align:right;">' + row.total + '</td>' +
                '<td style="padding:6px 8px;border-bottom:1px solid #d5dbe3;text-align:right;">' + row.inTreatment + '</td>' +
                '<td style="padding:6px 8px;border-bottom:1px solid #d5dbe3;text-align:right;">' + row.discharged + '</td></tr>';
        }).join('');
        var headCell = 'text-align:left;padding:6px 8px;border-bottom:2px solid #0d6efd;';
        var numHead = 'text-align:right;padding:6px 8px;border-bottom:2px solid #0d6efd;';
        sheet.innerHTML = '<h1 style="font-size:22px;margin:0 0 6px;">Республиканская специализированная психиатрическая больница</h1>' +
            '<p style="margin:0 0 16px;">Отчет по кодам МКБ' + (ui.reportCode ? '. Код ' + esc(ui.reportCode) : '') + '. ' + formatDate(todayISO()) + '</p>' +
            '<table style="width:100%;border-collapse:collapse;font-size:13px;"><thead><tr>' +
            '<th style="' + headCell + '">Код МКБ</th><th style="' + headCell + '">Название заболевания</th>' +
            '<th style="' + numHead + '">Всего</th><th style="' + numHead + '">На лечении</th><th style="' + numHead + '">Выписано</th>' +
            '</tr></thead><tbody>' + body +
            '<tr><td colspan="2" style="padding:8px 8px;font-weight:700;">Итого</td>' +
            '<td style="padding:8px;text-align:right;font-weight:700;">' + totals.total + '</td>' +
            '<td style="padding:8px;text-align:right;font-weight:700;">' + totals.inTreatment + '</td>' +
            '<td style="padding:8px;text-align:right;font-weight:700;">' + totals.discharged + '</td></tr>' +
            '</tbody></table>';
        return sheet;
    }

    function releasePdfButton() {
        ui.pdfBusy = false;
        var current = document.querySelector('[data-action="pdf"]');
        if (!current) return;
        current.disabled = false;
        current.textContent = 'Скачать PDF';
    }

    function downloadPdf() {
        if (ui.pdfBusy) return;
        ui.pdfBusy = true;
        var button = document.querySelector('[data-action="pdf"]');
        if (button) {
            button.disabled = true;
            button.textContent = 'Готовим PDF…';
        }
        var sheet = null;
        try {
            sheet = reportSheet(reportRows());
            document.body.appendChild(sheet);
        } catch (err) {
            if (sheet && sheet.parentNode) sheet.remove();
            releasePdfButton();
            toast('Не удалось создать PDF', 'error');
            return;
        }
        ensurePdf().then(function (pdf) {
            return pdf().set({
                margin: 10,
                filename: 'Отчет_МКБ_' + fileDate() + '.pdf',
                image: { type: 'jpeg', quality: 0.98 },
                html2canvas: { scale: 2, backgroundColor: '#ffffff' },
                jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }
            }).from(sheet).save();
        }).then(function () {
            if (sheet && sheet.parentNode) sheet.remove();
            releasePdfButton();
            toast('Отчет сохранен');
        }).catch(function () {
            if (sheet && sheet.parentNode) sheet.remove();
            releasePdfButton();
            toast('Не удалось создать PDF', 'error');
        });
    }

    /* --- Сохранение пациента --- */

    function readForm(form) {
        var data = new FormData(form);
        var values = {};
        data.forEach(function (value, key) { values[key] = String(value); });
        return values;
    }

    function resolveIcd(input) {
        if (!input) return '';
        var picked = input.getAttribute('data-code') || '';
        var text = input.value.trim();
        if (!text) return '';
        if (picked && icdLabel(picked).toLowerCase() === text.toLowerCase()) return picked;
        var exact = ICD.find(function (item) {
            return item.code.toLowerCase() === text.toLowerCase() || icdLabel(item.code).toLowerCase() === text.toLowerCase();
        });
        return exact ? exact.code : null;
    }

    function validatePatient(values, icd) {
        var errors = {};
        if (!clean(values.last_name)) errors.last_name = 'Укажите фамилию.';
        else if (clean(values.last_name).length > LIMIT.name) errors.last_name = 'Фамилия слишком длинная.';
        if (!clean(values.first_name)) errors.first_name = 'Укажите имя.';
        else if (clean(values.first_name).length > LIMIT.name) errors.first_name = 'Имя слишком длинное.';
        if (clean(values.middle_name).length > LIMIT.name) errors.middle_name = 'Отчество слишком длинное.';
        if (!values.birth_date) errors.birth_date = 'Укажите дату рождения.';
        else if (!isRealDate(values.birth_date)) errors.birth_date = 'Укажите корректную дату.';
        else if (values.birth_date > todayISO()) errors.birth_date = 'Дата не может быть в будущем.';
        if (clean(values.passport).length > LIMIT.passport) errors.passport = 'Паспортные данные слишком длинные.';
        if (clean(values.phones).length > LIMIT.phone) errors.phones = 'Телефоны слишком длинные.';
        if (clean(values.address_reg).length > LIMIT.address) errors.address_reg = 'Адрес регистрации слишком длинный.';
        if (clean(values.address_live).length > LIMIT.address) errors.address_live = 'Адрес проживания слишком длинный.';
        if (values.marital_status && MARITAL.indexOf(values.marital_status) < 0) errors.marital_status = 'Выберите семейное положение из списка.';
        if (icd === null) errors.icd = 'Выберите код из справочника или очистите поле.';
        if (clean(values.diagnosis).length > LIMIT.text) errors.diagnosis = 'Диагноз слишком длинный.';
        if (values.observation_type && OBSERVATION.indexOf(normalizeObservation(values.observation_type)) < 0) errors.observation_type = 'Выберите вид наблюдения из списка.';
        if (values.disability && DISABILITY.indexOf(values.disability) < 0) errors.disability = 'Выберите инвалидность из списка.';
        if (clean(values.chronic_diseases).length > LIMIT.text) errors.chronic_diseases = 'Текст слишком длинный.';
        if (values.date_admission) {
            if (!isRealDate(values.date_admission)) errors.date_admission = 'Укажите корректную дату.';
            else if (values.date_admission > todayISO()) errors.date_admission = 'Дата не может быть в будущем.';
            else if (isRealDate(values.birth_date) && values.date_admission < values.birth_date) errors.date_admission = 'Дата не может быть раньше даты рождения.';
        }
        if (values.date_discharge) {
            if (!isRealDate(values.date_discharge)) errors.date_discharge = 'Укажите корректную дату.';
            else if (values.date_discharge > todayISO()) errors.date_discharge = 'Дата не может быть в будущем.';
            else if (isRealDate(values.date_admission) && values.date_discharge < values.date_admission) errors.date_discharge = 'Дата снятия не может быть раньше даты взятия.';
        }
        if (clean(values.workplace).length > LIMIT.workplace) errors.workplace = 'Место работы слишком длинное.';
        return errors;
    }

    function armSave(form) {
        if (ui.saving || !form.isConnected) return false;
        ui.saving = true;
        var button = form.querySelector('button[type="submit"]');
        if (button) {
            button.disabled = true;
            button.textContent = 'Сохранение...';
        }
        return true;
    }

    function savePatient(form) {
        if (!armSave(form)) return;
        var values = readForm(form);
        var icdInput = document.getElementById('icd');
        var icd = resolveIcd(icdInput);
        var errors = validatePatient(values, icd);
        if (Object.keys(errors).length) {
            ui.saving = false;
            ui.errors = errors;
            ui.draft = patientFromForm(form);
            if (icdInput) ui.draft.icdText = icdInput.value;
            ui.draft.icd = icd || '';
            render();
            var bad = document.querySelector('.invalid');
            if (bad) bad.focus();
            return;
        }
        var entered = patientFromForm(form);
        entered.icd = icd || '';
        var cleanPatient = {
            last_name: entered.last_name,
            first_name: entered.first_name,
            middle_name: entered.middle_name,
            birth_date: entered.birth_date,
            gender: entered.gender,
            passport: entered.passport,
            phones: entered.phones,
            phone: entered.phones,
            address_reg: entered.address_reg,
            address_live: entered.address_live,
            address: entered.address_reg,
            marital_status: entered.marital_status,
            icd: icd,
            icd10_code: icd,
            diagnosis: entered.diagnosis,
            observation_type: normalizeObservation(entered.observation_type),
            disability: entered.disability,
            chronic_diseases: entered.chronic_diseases,
            date_admission: entered.date_admission,
            date_discharge: entered.date_discharge,
            workplace: entered.workplace,
            status: entered.status
        };
        var db = loadDB();
        if (ui.modal === 'edit') {
            var index = db.patients.findIndex(function (p) { return String(p.id) === String(ui.patientId); });
            if (index < 0) {
                ui.saving = false;
                toast('Карточка не найдена');
                closeModal();
                return;
            }
            cleanPatient.id = db.patients[index].id;
            var previous = db.patients[index];
            var statusChanged = (previous.status === 'discharged' ? 'discharged' : 'in_treatment') !== cleanPatient.status;
            var dataChanged = differs(profileSnapshot(previous), profileSnapshot(cleanPatient), PROFILE_KEYS);
            db.patients[index] = cleanPatient;
            if (statusChanged && cleanPatient.status === 'discharged') pushAudit(db, 'update', 'Выписал пациента ' + quotedName(cleanPatient) + '.');
            else if (statusChanged) pushAudit(db, 'update', 'Вернул на лечение пациента ' + quotedName(cleanPatient) + '.');
            if (dataChanged) pushAudit(db, 'update', 'Изменил данные пациента ' + quotedName(cleanPatient) + '.');
            if (!saveDB(db)) {
                ui.saving = false;
                var again = document.querySelector('[data-form="patient"] button[type="submit"]');
                if (again) { again.disabled = false; again.textContent = 'Сохранить'; }
                return;
            }
            ui.modal = false;
            ui.draft = null;
            ui.errors = {};
            ui.formBase = null;
            ui.discard = '';
            render();
            ui.saving = false;
            toast('Данные пациента обновлены');
            return;
        }
        cleanPatient.id = nextId();
        db.patients.push(cleanPatient);
        pushAudit(db, 'create', 'Создал пациента ' + quotedName(cleanPatient) + '.');
        if (!saveDB(db)) {
            ui.saving = false;
            var againAdd = document.querySelector('[data-form="patient"] button[type="submit"]');
            if (againAdd) { againAdd.disabled = false; againAdd.textContent = 'Сохранить'; }
            return;
        }
        ui.modal = false;
        ui.draft = null;
        ui.errors = {};
        ui.formBase = null;
        ui.discard = '';
        ui.page = 1;
        render();
        ui.saving = false;
        toast('Пациент успешно добавлен');
    }

    function openModal() {
        ui.modal = 'add';
        ui.confirm = '';
        ui.draft = null;
        ui.errors = {};
        ui.discard = '';
        ui.formBase = emptyPatientDraft();
        render();
        var last = document.getElementById('last_name');
        if (last) last.focus();
    }

    function openEdit() {
        var patient = findPatient(ui.patientId);
        if (!patient) {
            toast('Карточка не найдена');
            return;
        }
        var base = draftFrom(patient);
        ui.modal = 'edit';
        ui.confirm = '';
        ui.draft = draftFrom(patient);
        ui.formBase = base;
        ui.errors = {};
        ui.discard = '';
        render();
        var last = document.getElementById('last_name');
        if (last) last.focus();
    }

    function askStatus() {
        var patient = findPatient(ui.patientId);
        if (!patient) return;
        ui.modal = false;
        ui.draft = null;
        ui.errors = {};
        ui.confirm = patient.status === 'discharged' ? 'return' : 'discharge';
        render();
    }

    function applyStatus() {
        var db = loadDB();
        var patient = db.patients.find(function (p) { return String(p.id) === String(ui.patientId); });
        if (!patient) {
            ui.confirm = '';
            toast('Карточка не найдена');
            render();
            return;
        }
        if (ui.confirm !== 'discharge' && ui.confirm !== 'return') return;
        var discharge = ui.confirm === 'discharge';
        patient.status = discharge ? 'discharged' : 'in_treatment';
        pushAudit(db, 'update', (discharge ? 'Выписал пациента ' : 'Вернул на лечение пациента ') + quotedName(patient) + '.');
        if (!saveDB(db)) {
            ui.confirm = '';
            render();
            return;
        }
        ui.confirm = '';
        render();
        toast(discharge ? 'Пациент выписан' : 'Пациент возвращен на лечение');
    }

    function askDelete() {
        if (!isChief()) {
            denyAccess();
            return;
        }
        if (!findPatient(ui.patientId)) return;
        ui.modal = false;
        ui.draft = null;
        ui.errors = {};
        clearVisit();
        ui.confirm = 'delete';
        render();
    }

    function deletePatient() {
        if (!isChief()) {
            ui.confirm = '';
            denyAccess();
            render();
            return;
        }
        var db = loadDB();
        var id = String(ui.patientId);
        var person = db.patients.find(function (p) { return String(p.id) === id; });
        var before = db.patients.length;
        db.patients = db.patients.filter(function (p) { return String(p.id) !== id; });
        if (db.patients.length === before) {
            ui.confirm = '';
            ui.screen = 'list';
            ui.patientId = null;
            toast('Карточка не найдена');
            render();
            return;
        }
        db.visits = db.visits.filter(function (v) { return String(v.patient_id) !== id; });
        if (person) pushAudit(db, 'delete', 'Удалил пациента ' + quotedName(person) + '.');
        if (!saveDB(db)) {
            ui.confirm = '';
            render();
            return;
        }
        ui.confirm = '';
        ui.screen = 'list';
        ui.patientId = null;
        render();
        toast('Пациент удален');
    }

    function clearVisit() {
        ui.visitMode = '';
        ui.visitId = null;
        ui.visitDraft = null;
        ui.visitErrors = {};
        ui.visitBase = null;
        if (ui.discard === 'visit') ui.discard = '';
    }

    function backToList() {
        ui.screen = 'list';
        ui.modal = false;
        ui.confirm = '';
        ui.draft = null;
        ui.errors = {};
        clearVisit();
        clearStaffForm();
        ui.staffConfirm = false;
        ui.auditConfirm = false;
        render();
    }

    function closeModal() {
        ui.modal = false;
        ui.draft = null;
        ui.errors = {};
        ui.formBase = null;
        if (ui.discard === 'patient') ui.discard = '';
        render();
    }

    function openCard(id) {
        if (!findPatient(id)) {
            toast('Карточка не найдена');
            return;
        }
        ui.screen = 'card';
        ui.patientId = id;
        ui.modal = false;
        ui.confirm = '';
        ui.draft = null;
        ui.errors = {};
        clearVisit();
        render();
    }

    /* --- Визиты --- */

    function openAddVisit() {
        if (!findPatient(ui.patientId)) return;
        ui.modal = false;
        ui.confirm = '';
        ui.draft = null;
        ui.errors = {};
        ui.visitMode = 'add';
        ui.visitId = null;
        ui.visitDraft = emptyVisitDraft();
        ui.visitBase = emptyVisitDraft();
        ui.visitErrors = {};
        ui.discard = '';
        render();
        var date = document.getElementById('date');
        if (date) date.focus();
    }

    function closeVisit() {
        clearVisit();
        render();
    }

    function openVisit(id) {
        var visit = findVisit(id);
        if (!visit) {
            toast('Запись не найдена');
            return;
        }
        ui.modal = false;
        ui.confirm = '';
        ui.visitMode = 'view';
        ui.visitId = visit.id;
        ui.visitDraft = null;
        ui.visitErrors = {};
        render();
    }

    function saveVisit(form) {
        if (!armSave(form)) return;
        var patient = findPatient(ui.patientId);
        if (!patient) {
            ui.saving = false;
            toast('Карточка не найдена');
            closeVisit();
            return;
        }
        var values = readForm(form);
        var icdInput = document.getElementById('icd');
        var icd = resolveIcd(icdInput);
        var errors = {};
        if (!values.date) errors.date = 'Укажите дату визита.';
        else if (!isRealDate(values.date)) errors.date = 'Укажите корректную дату.';
        else if (values.date > todayISO()) errors.date = 'Дата визита не может быть в будущем.';
        else if (isRealDate(patient.birth_date) && values.date < patient.birth_date) errors.date = 'Дата визита не может быть раньше даты рождения.';
        if (!icd) errors.icd = icd === null ? 'Выберите код из справочника.' : 'Укажите код МКБ.';
        if (String(values.diagnosis || '').trim().length > LIMIT.text) errors.diagnosis = 'Диагноз слишком длинный. Сократите текст.';
        if (String(values.notes || '').trim().length > LIMIT.text) errors.notes = 'Заметки слишком длинные. Сократите текст.';
        if (Object.keys(errors).length) {
            ui.saving = false;
            ui.visitErrors = errors;
            ui.visitDraft = {
                date: values.date || '',
                icd: icd || '',
                icdText: icdInput ? icdInput.value : '',
                diagnosis: values.diagnosis || '',
                notes: values.notes || ''
            };
            render();
            var bad = document.querySelector('.invalid');
            if (bad) bad.focus();
            return;
        }
        var db = loadDB();
        db.visits.push({
            id: nextId(),
            patient_id: patient.id,
            date: values.date,
            icd: icd,
            diagnosis: String(values.diagnosis || '').trim(),
            notes: String(values.notes || '').trim()
        });
        pushAudit(db, 'create', 'Добавил визит для пациента ' + quotedName(patient) + '.');
        if (!saveDB(db)) {
            ui.saving = false;
            var againVisit = document.querySelector('[data-form="visit"] button[type="submit"]');
            if (againVisit) { againVisit.disabled = false; againVisit.textContent = 'Сохранить'; }
            return;
        }
        clearVisit();
        render();
        ui.saving = false;
        toast('Визит успешно добавлен');
    }

    function deleteVisit() {
        if (!isChief()) {
            clearVisit();
            denyAccess();
            render();
            return;
        }
        var db = loadDB();
        var person = findPatient(ui.patientId);
        var before = db.visits.length;
        db.visits = db.visits.filter(function (v) {
            return !(String(v.id) === String(ui.visitId) && String(v.patient_id) === String(ui.patientId));
        });
        if (db.visits.length === before) {
            clearVisit();
            toast('Запись не найдена');
            render();
            return;
        }
        if (person) pushAudit(db, 'delete', 'Удалил визит для пациента ' + quotedName(person) + '.');
        if (!saveDB(db)) {
            render();
            return;
        }
        clearVisit();
        render();
        toast('Визит удален');
    }

    function login(form) {
        var values = readForm(form);
        var loginName = String(values.login || '').trim();
        var password = String(values.password || '');
        var roleId = '';
        Object.keys(ROLES).some(function (id) {
            if (ROLES[id].login === loginName && ROLES[id].password === password) {
                roleId = id;
                return true;
            }
            return false;
        });
        if (roleId) {
            try {
                sessionStorage.setItem(AUTH_KEY, '1');
                sessionStorage.setItem(ROLE_KEY, roleId);
                sessionStorage.setItem(ACTIVITY_KEY, String(Date.now()));
            } catch (err) { /* вкладка без хранилища */ }
            lastStamp = Date.now();
            ui.loginError = '';
            ui.loginNote = '';
            ui.screen = 'list';
            render();
            return;
        }
        ui.loginError = 'Неверный логин или пароль';
        render();
    }

    function logout() {
        try { sessionStorage.clear(); } catch (err) { /* уже вышли */ }
        location.reload();
    }

    function sessionExpired() {
        try {
            var last = Number(sessionStorage.getItem(ACTIVITY_KEY) || 0);
            if (!last) return false;
            return Date.now() - last >= IDLE_MS;
        } catch (err) {
            return false;
        }
    }

    function stampActivity(force) {
        if (!isAuthed() || sessionExpired()) return;
        var now = Date.now();
        if (!force && now - lastStamp < 15000) return;
        lastStamp = now;
        try { sessionStorage.setItem(ACTIVITY_KEY, String(now)); } catch (err) { /* нет хранилища */ }
    }

    function endSession() {
        try {
            sessionStorage.removeItem(AUTH_KEY);
            sessionStorage.removeItem(ROLE_KEY);
            sessionStorage.removeItem(ACTIVITY_KEY);
        } catch (err) { /* уже закрыта */ }
        pendingImport = null;
        lastStamp = 0;
        ui.loginNote = SESSION_TEXT;
        ui.loginError = '';
        ui.screen = 'list';
        ui.patientId = null;
        ui.modal = false;
        ui.confirm = '';
        ui.draft = null;
        ui.errors = {};
        ui.discard = '';
        ui.saving = false;
        ui.dataMode = '';
        ui.formBase = null;
        ui.resetAsk = false;
        ui.importError = '';
        ui.help = false;
        ui.staffModal = false;
        ui.staffConfirm = false;
        ui.staffDraft = null;
        ui.staffErrors = {};
        ui.staffBase = null;
        ui.staffId = null;
        ui.auditPage = 1;
        ui.auditConfirm = false;
        clearVisit();
        render();
    }

    function onActivity() {
        if (!isAuthed()) return;
        if (sessionExpired()) endSession();
        else stampActivity(false);
    }

    function normalizeBackup(raw) {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
        if (raw.app != null && raw.app !== 'psych_db') return null;
        if (!Array.isArray(raw.patients) || !Array.isArray(raw.visits)) return null;
        var patientsOk = raw.patients.every(function (item) {
            return isRecord(item) && typeof item.last_name === 'string' && typeof item.first_name === 'string';
        });
        var visitsOk = raw.visits.every(function (item) {
            return isRecord(item) && item.patient_id != null && typeof item.date === 'string';
        });
        if (!patientsOk || !visitsOk) return null;
        var staff = raw.staff == null ? [] : raw.staff;
        if (!Array.isArray(staff)) return null;
        var staffOk = staff.every(function (item) {
            return isRecord(item) && typeof item.last_name === 'string' && typeof item.first_name === 'string';
        });
        if (!staffOk) return null;
        var logs = raw.audit_logs == null ? [] : raw.audit_logs;
        if (!Array.isArray(logs)) return null;
        var logsOk = logs.every(function (item) {
            return isRecord(item) && typeof item.text === 'string';
        });
        if (!logsOk) return null;
        return { patients: raw.patients, visits: raw.visits, staff: staff, audit_logs: logs };
    }

    function downloadBackup() {
        var db = loadDB();
        var payload = { app: 'psych_db', patients: db.patients, visits: db.visits, staff: db.staff || [], audit_logs: db.audit_logs || [] };
        var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
        var link = document.createElement('a');
        var url = URL.createObjectURL(blob);
        link.href = url;
        link.download = 'backup_psych_' + todayISO() + '.json';
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
        markBackup();
        render();
        toast('Резервная копия сохранена');
    }

    function openHelp() {
        if (ui.modal || ui.visitMode || ui.confirm || ui.discard || ui.dataMode || ui.resetAsk || ui.staffModal || ui.staffConfirm || ui.auditConfirm) return;
        ui.help = true;
        render();
    }

    function closeHelp() {
        ui.help = false;
        render();
    }

    function openSettings() {
        if (ui.modal || ui.visitMode || ui.confirm || ui.discard || ui.help || ui.staffModal || ui.staffConfirm || ui.auditConfirm) return;
        pendingImport = null;
        ui.importError = '';
        ui.dataMode = 'settings';
        render();
    }

    function closeSettings() {
        pendingImport = null;
        ui.importError = '';
        ui.dataMode = '';
        render();
    }

    function readBackupFile(file) {
        if (!file) return;
        if (file.size > 5 * 1024 * 1024) {
            ui.importError = 'Файл слишком большой';
            toast(ui.importError, 'error');
            render();
            return;
        }
        var reader = new FileReader();
        reader.onload = function () {
            var parsed = null;
            try { parsed = JSON.parse(String(reader.result || '')); } catch (err) { parsed = null; }
            var db = normalizeBackup(parsed);
            if (!db) {
                pendingImport = null;
                ui.importError = FORMAT_ERROR;
                ui.dataMode = 'settings';
                render();
                toast(FORMAT_ERROR, 'error');
                return;
            }
            pendingImport = db;
            ui.importError = '';
            ui.dataMode = 'import';
            render();
        };
        reader.onerror = function () {
            ui.importError = FORMAT_ERROR;
            toast(FORMAT_ERROR, 'error');
            render();
        };
        reader.readAsText(file);
    }

    function applyImport() {
        if (!pendingImport) return;
        var wasLocked = dbLocked;
        dbLocked = false;
        if (!saveDB(pendingImport)) {
            dbLocked = wasLocked;
            return;
        }
        pendingImport = null;
        ui.importError = '';
        ui.dataMode = '';
        ui.page = 1;
        ui.modal = false;
        ui.confirm = '';
        ui.draft = null;
        ui.errors = {};
        ui.discard = '';
        clearVisit();
        clearStaffForm();
        ui.staffConfirm = false;
        ui.staffPage = 1;
        if (ui.screen === 'card' && !findPatient(ui.patientId)) {
            ui.screen = 'list';
            ui.patientId = null;
        }
        render();
        toast('База загружена');
    }

    function resetBroken() {
        dbLocked = false;
        dbCache = null;
        ui.resetAsk = false;
        if (!saveDB(emptyDB())) return;
        render();
        toast('База очищена');
    }

    function showIcdList(query) {
        var list = document.getElementById('icd-list');
        if (!list) return;
        var q = String(query || '').trim().toLowerCase();
        var items = ICD.filter(function (item) {
            if (!q) return true;
            return item.code.toLowerCase().indexOf(q) !== -1 || item.title.toLowerCase().indexOf(q) !== -1;
        });
        if (!items.length) {
            list.innerHTML = '<li class="muted" style="padding:8px">Нет такого кода</li>';
            list.hidden = false;
            return;
        }
        list.innerHTML = items.map(function (item) {
            return '<li><button type="button" data-icd="' + esc(item.code) + '" data-label="' + esc(icdLabel(item.code)) + '">' +
                '<span class="combo-code">' + esc(item.code) + '</span>' + esc(item.title) + '</button></li>';
        }).join('');
        list.hidden = false;
    }

    function hideIcdList() {
        var list = document.getElementById('icd-list');
        if (list) list.hidden = true;
    }

    function closeObserve() {
        ui.observeOpen = false;
        ui.observeForm = false;
        ui.observeId = null;
        render();
    }

    function openObserveFromTable(id) {
        ui.observeOpen = true;
        ui.observeForm = false;
        ui.observeId = id;
        render();
    }

    function openObserveFromForm() {
        var form = document.querySelector('[data-form="patient"]');
        if (form) ui.draft = patientFromForm(form);
        ui.observeOpen = true;
        ui.observeForm = true;
        ui.observeId = null;
        render();
    }

    function setObservation(value) {
        var next = value ? normalizeObservation(value) : '';
        if (next && OBSERVATION.indexOf(next) < 0) return;
        if (ui.observeForm) {
            if (!ui.draft) ui.draft = blankProfile();
            ui.draft.observation_type = next;
            ui.observeOpen = false;
            ui.observeForm = false;
            render();
            return;
        }
        var db = loadDB();
        var patient = db.patients.find(function (item) { return String(item.id) === String(ui.observeId); });
        if (!patient) {
            closeObserve();
            toast('Карточка не найдена');
            return;
        }
        var prev = normalizeObservation(patient.observation_type);
        ui.observeOpen = false;
        ui.observeId = null;
        if (prev === next) {
            render();
            return;
        }
        patient.observation_type = next;
        pushAudit(db, 'update', 'Изменил вид наблюдения пациента ' + quotedName(patient) + (next ? ' на ' + next : '') + '.');
        if (!saveDB(db)) {
            render();
            return;
        }
        render();
        toast(next ? 'Вид наблюдения: ' + next : 'Вид наблюдения снят');
    }

    document.addEventListener('click', function (e) {
        var icdBtn = e.target.closest('[data-icd]');
        if (icdBtn) {
            var input = document.getElementById('icd');
            if (input) {
                input.value = icdBtn.getAttribute('data-label');
                input.setAttribute('data-code', icdBtn.getAttribute('data-icd'));
                input.classList.remove('invalid');
            }
            hideIcdList();
            return;
        }
        if (!e.target.closest('.combo')) hideIcdList();

        if (e.target.classList && e.target.classList.contains('modal-back')) {
            var layer = e.target.getAttribute('data-layer');
            if (layer === 'discard') { ui.discard = ''; render(); }
            else if (layer === 'import') { pendingImport = null; ui.dataMode = 'settings'; render(); }
            else if (layer === 'settings') closeSettings();
            else if (layer === 'patient') askClose('patient');
            else if (layer === 'visit') askClose('visit');
            else if (layer === 'visit-view') closeVisit();
            else if (layer === 'visit-delete') { ui.visitMode = 'view'; render(); }
            else if (layer === 'status') { ui.confirm = ''; render(); }
            else if (layer === 'reset') { ui.resetAsk = false; render(); }
            else if (layer === 'help') closeHelp();
            else if (layer === 'staff') askClose('staff');
            else if (layer === 'staff-delete') { ui.staffConfirm = false; render(); }
            else if (layer === 'audit-clear') { ui.auditConfirm = false; render(); }
            else if (layer === 'observe') closeObserve();
            return;
        }

        var pageBtn = e.target.closest('[data-page]');
        if (pageBtn && !pageBtn.disabled) {
            var mark = pageBtn.getAttribute('data-page');
            var pageKey = pageBtn.getAttribute('data-pager') === 'staff' ? 'staffPage' : pageBtn.getAttribute('data-pager') === 'audit' ? 'auditPage' : 'page';
            if (mark === 'prev') ui[pageKey] -= 1;
            else if (mark === 'next') ui[pageKey] += 1;
            else ui[pageKey] = Number(mark);
            render();
            return;
        }
        var actionBtn = e.target.closest('[data-action]');
        if (!actionBtn) return;
        var action = actionBtn.getAttribute('data-action');
        if (action === 'logout') logout();
        else if (action === 'add') openModal();
        else if (action === 'close-modal') askClose('patient');
        else if (action === 'cancel-status') { ui.confirm = ''; render(); }
        else if (action === 'keep-form') { ui.discard = ''; render(); }
        else if (action === 'discard-form') {
            var kind = ui.discard;
            ui.discard = '';
            if (kind === 'visit') closeVisit();
            else if (kind === 'staff') closeStaffModal();
            else closeModal();
        }
        else if (action === 'help') openHelp();
        else if (action === 'close-help') closeHelp();
        else if (action === 'settings') openSettings();
        else if (action === 'close-settings') closeSettings();
        else if (action === 'backup') downloadBackup();
        else if (action === 'pick-backup') {
            var fileInput = document.getElementById('backup-file');
            if (fileInput) fileInput.click();
        }
        else if (action === 'cancel-import') { pendingImport = null; ui.dataMode = 'settings'; render(); }
        else if (action === 'apply-import') applyImport();
        else if (action === 'ask-reset-db') { ui.resetAsk = true; render(); }
        else if (action === 'cancel-reset') { ui.resetAsk = false; render(); }
        else if (action === 'apply-reset') resetBroken();
        else if (action === 'sort') sortPatients(actionBtn.getAttribute('data-sort'));
        else if (action === 'open') openCard(actionBtn.getAttribute('data-id'));
        else if (action === 'observe-open') openObserveFromTable(actionBtn.getAttribute('data-id'));
        else if (action === 'observe-form') openObserveFromForm();
        else if (action === 'observe-set') setObservation(actionBtn.getAttribute('data-value'));
        else if (action === 'observe-close') closeObserve();
        else if (action === 'back') backToList();
        else if (action === 'reports') openReports();
        else if (action === 'audit') openAudit();
        else if (action === 'ask-clear-audit') {
            if (!isChief()) denyAccess();
            else { ui.auditConfirm = true; render(); }
        }
        else if (action === 'cancel-clear-audit') { ui.auditConfirm = false; render(); }
        else if (action === 'download-audit') downloadAudit();
        else if (action === 'clear-audit') clearAudit();
        else if (action === 'build-report') buildReport();
        else if (action === 'pdf') downloadPdf();
        else if (action === 'print-card') window.print();
        else if (action === 'edit') openEdit();
        else if (action === 'ask-status') askStatus();
        else if (action === 'ask-delete') askDelete();
        else if (action === 'delete-patient') deletePatient();
        else if (action === 'apply-status') applyStatus();
        else if (action === 'add-visit') openAddVisit();
        else if (action === 'close-visit') {
            if (ui.visitMode === 'add') askClose('visit');
            else closeVisit();
        }
        else if (action === 'view-visit') openVisit(actionBtn.getAttribute('data-id'));
        else if (action === 'ask-delete-visit') {
            if (!isChief()) denyAccess();
            else { ui.visitMode = 'delete'; render(); }
        }
        else if (action === 'cancel-delete-visit') { ui.visitMode = 'view'; render(); }
        else if (action === 'delete-visit') deleteVisit();
        else if (action === 'staff') openStaff();
        else if (action === 'add-staff') openAddStaff();
        else if (action === 'close-staff') askClose('staff');
        else if (action === 'edit-staff') openEditStaff(actionBtn.getAttribute('data-id'));
        else if (action === 'ask-delete-staff') askDeleteStaff(actionBtn.getAttribute('data-id'));
        else if (action === 'cancel-delete-staff') { ui.staffConfirm = false; render(); }
        else if (action === 'delete-staff') deleteStaff();
    });

    document.addEventListener('submit', function (e) {
        var kind = e.target.getAttribute('data-form');
        if (!kind) return;
        e.preventDefault();
        if (kind === 'login') login(e.target);
        else if (kind === 'patient') savePatient(e.target);
        else if (kind === 'visit') saveVisit(e.target);
        else if (kind === 'staff') saveStaff(e.target);
    });

    document.addEventListener('input', function (e) {
        if (e.target.id === 'q') {
            ui.query = e.target.value;
            ui.page = 1;
            var pos = e.target.selectionStart;
            render();
            var again = document.getElementById('q');
            if (again) {
                again.focus();
                if (pos != null) again.setSelectionRange(pos, pos);
            }
        }
        if (e.target.id === 'staff-q') {
            ui.staffQuery = e.target.value;
            ui.staffPage = 1;
            var staffPos = e.target.selectionStart;
            render();
            var staffAgain = document.getElementById('staff-q');
            if (staffAgain) {
                staffAgain.focus();
                if (staffPos != null) staffAgain.setSelectionRange(staffPos, staffPos);
            }
        }
        if (e.target.id === 'icd') {
            e.target.setAttribute('data-code', '');
            showIcdList(e.target.value);
        }
    });

    document.addEventListener('change', function (e) {
        if (e.target.id === 'backup-file') {
            var picked = e.target.files && e.target.files[0];
            e.target.value = '';
            readBackupFile(picked);
            return;
        }
        if (e.target.id === 'status') {
            ui.status = e.target.value;
            ui.page = 1;
            render();
        }
    });

    document.addEventListener('focusin', function (e) {
        if (e.target.id === 'icd') showIcdList(e.target.value);
    });

    document.addEventListener('keydown', function (e) {
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
            if (ui.discard || ui.confirm || ui.staffConfirm || ui.auditConfirm || ui.visitMode === 'delete' || ui.dataMode === 'import') return;
            var form = e.target.closest && e.target.closest('[data-form="patient"], [data-form="visit"], [data-form="staff"]');
            if (!form) return;
            e.preventDefault();
            if (typeof form.requestSubmit === 'function') form.requestSubmit();
            return;
        }
        if (e.key !== 'Escape') return;
        if (ui.observeOpen) { closeObserve(); return; }
        var icdList = document.getElementById('icd-list');
        if (icdList && !icdList.hidden) {
            icdList.hidden = true;
            return;
        }
        if (ui.help) { closeHelp(); return; }
        if (ui.resetAsk) { ui.resetAsk = false; render(); return; }
        if (ui.dataMode === 'import') {
            pendingImport = null;
            ui.dataMode = 'settings';
            render();
            return;
        }
        if (ui.discard) {
            ui.discard = '';
            render();
            return;
        }
        if (ui.dataMode === 'settings') {
            closeSettings();
            return;
        }
        if (ui.visitMode === 'delete') {
            ui.visitMode = 'view';
            render();
            return;
        }
        if (ui.visitMode === 'add') {
            askClose('visit');
            return;
        }
        if (ui.visitMode) {
            closeVisit();
            return;
        }
        if (ui.confirm) {
            ui.confirm = '';
            render();
            return;
        }
        if (ui.auditConfirm) { ui.auditConfirm = false; render(); return; }
        if (ui.staffConfirm) { ui.staffConfirm = false; render(); return; }
        if (ui.staffModal) { askClose('staff'); return; }
        if (ui.modal) askClose('patient');
    });

    window.addEventListener('beforeunload', function (e) {
        if (!ui.modal && ui.visitMode !== 'add' && !ui.staffModal) return;
        e.preventDefault();
        e.returnValue = 'Изменения могут не сохраниться. Вы уверены?';
    });

    ['pointerdown', 'keydown'].forEach(function (name) {
        document.addEventListener(name, onActivity, true);
    });
    document.addEventListener('visibilitychange', function () {
        if (document.visibilityState !== 'visible' || !isAuthed()) return;
        if (sessionExpired()) endSession();
        else stampActivity(true);
    });
    window.addEventListener('focus', function () {
        if (!isAuthed()) return;
        if (sessionExpired()) endSession();
    });
    setInterval(function () {
        if (isAuthed() && sessionExpired()) endSession();
    }, 15000);

    try {
        ensureDB();
        if (isAuthed() && sessionExpired()) endSession();
        else {
            if (isAuthed()) stampActivity(true);
            render();
        }
    } catch (err) {
        if (app) {
            app.innerHTML = '<div class="login-page"><div class="login-card"><h1>Не удалось открыть программу</h1>' +
                '<p class="lead">Обновите страницу. Если ошибка повторится, восстановите резервную копию.</p></div></div>';
        }
    }
})();
