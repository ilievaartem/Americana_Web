import Link from 'next/link'

export default function CreditsPage() {
  return <main className="shell">
    <section className="report">
      <p className="section-label">Americana English</p>
      <h1>Джерела матеріалів</h1>
      <h2>Фотографії</h2>
      <p>
        Фото від Shixart1985 зменшено та конвертовано в WebP.
        {' '}<a href="https://commons.wikimedia.org/wiki/File:Customers_shop_for_fruit_and_vegetables_at_an_outdoor_market_stall_in_daylight.jpg">Оригінал на Wikimedia Commons</a>
        {' · '}<a href="https://creativecommons.org/licenses/by/2.0/">CC BY 2.0</a>
      </p>
      <p>
        Фото платформи Центрального вокзалу Копенгагена зменшено та конвертовано в WebP.
        {' '}<a href="https://www.kristoffertrolle.com/">Kristoffer Trolle</a>
        {' · '}<a href="https://commons.wikimedia.org/wiki/File:Platforms_at_Copenhagen_Central_Station_(2024)_(1).jpg">Оригінал на Wikimedia Commons</a>
        {' · '}<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>
      </p>
      <p>
        Фото спільного саду (d-olwen-dee) зменшено та конвертовано в WebP.
        {' '}<a href="https://commons.wikimedia.org/wiki/File:Communal_Gardening.jpg">Оригінал на Wikimedia Commons</a>
        {' · '}<a href="https://creativecommons.org/licenses/by/2.0/">CC BY 2.0</a>
      </p>
      <p>
        Фото дороги з буйволами (Vinnie Cartabiano) зменшено та конвертовано в WebP.
        {' '}<a href="https://commons.wikimedia.org/wiki/File:-i---i-_(30028354148).jpg">Оригінал на Wikimedia Commons</a>
        {' · '}<a href="https://creativecommons.org/licenses/by/2.0/">CC BY 2.0</a>
      </p>
      <p>
        Фото пекарні (Martin Carpenter) зменшено та конвертовано в WebP.
        {' '}<a href="https://commons.wikimedia.org/wiki/File:Snapshot_In_Time_(68538465).jpeg">Оригінал на Wikimedia Commons</a>
        {' · '}<a href="https://creativecommons.org/licenses/by/3.0/">CC BY 3.0</a>
      </p>
      <p>
        Фото пікніка в парку (최광모) зменшено та конвертовано в WebP.
        {' '}<a href="https://commons.wikimedia.org/wiki/File:2015-06-06_16.10.45_최광모.jpg">Оригінал на Wikimedia Commons</a>
        {' · '}<a href="https://creativecommons.org/publicdomain/zero/1.0/">CC0</a>
      </p>
      <h2>Голосові доріжки</h2>
      <p>
        Диктанти, розмови й ситуації (файли mp3) озвучено синтезатором Piper з голосами LJ Speech, Norman, John і Kristin. Ці голоси створено з матеріалів суспільного надбання.
        {' '}<a href="https://github.com/rhasspy/piper">Piper</a>
      </p>
      <p>
        Записи англійською з корпусу LibriSpeech на основі читань LibriVox.
        {' '}<a href="https://www.openslr.org/12/">Джерело корпусу</a>
        {' · '}<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>
      </p>
      <p><a href="/english-assessment/media/listening-sources.md">Атрибуція окремих доріжок</a></p>
      <Link className="text-button" href="/">Повернутися до тесту</Link>
    </section>
  </main>
}
