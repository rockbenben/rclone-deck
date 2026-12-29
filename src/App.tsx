import { App as AntdApp, ConfigProvider } from 'antd';
import locale_enUS from 'antd/locale/en_US';
import locale_zhCN from 'antd/locale/zh_CN';
import locale_zhTW from 'antd/locale/zh_TW';
import locale_ja from 'antd/locale/ja_JP';
import locale_ko from 'antd/locale/ko_KR';
import locale_es from 'antd/locale/es_ES';
import locale_ptBR from 'antd/locale/pt_BR';
import locale_fr from 'antd/locale/fr_FR';
import locale_de from 'antd/locale/de_DE';
import locale_it from 'antd/locale/it_IT';
import locale_ru from 'antd/locale/ru_RU';
import locale_ar from 'antd/locale/ar_EG';
import locale_hi from 'antd/locale/hi_IN';
import locale_id from 'antd/locale/id_ID';
import locale_th from 'antd/locale/th_TH';
import locale_tr from 'antd/locale/tr_TR';
import locale_vi from 'antd/locale/vi_VN';
import locale_bn from 'antd/locale/bn_BD';
import { useLanguage } from './i18n';

import { Panel } from './Panel';
import { antdTheme, useTheme } from './theme';

/**
 * 只做两件事：把主题令牌交给 antd，再把 `<AntdApp>` 摆在**消费者外面**（裁定 R57 第一条）。
 *
 * 之前 `AntdApp.useApp()` 就写在渲染 `<AntdApp>` 的同一个组件里，provider 在消费者**自己**
 * 的子树里，antd 只能给回兜底上下文——`message.error` 不是函数，面板从此一条拒绝都没说过。
 * antd 文档的形状就是：provider 在外，用 `useApp()` 的那一层在内。
 * 不换成静态 `message.error(...)`（不走主题与上下文），也不自绘 toast。
 *
 * `ConfigProvider` 也在 `<AntdApp>` 外面：它给的是令牌，不是上下文，但同样不能被消费者自己包。
 */
export default function App() {
  const [theme] = useTheme();
  const [language] = useLanguage();
  return (
    <ConfigProvider locale={{ 'en': locale_enUS, 'zh-CN': locale_zhCN, 'zh-TW': locale_zhTW, 'ja': locale_ja, 'ko': locale_ko, 'es': locale_es, 'pt-BR': locale_ptBR, 'fr': locale_fr, 'de': locale_de, 'it': locale_it, 'ru': locale_ru, 'ar': locale_ar, 'hi': locale_hi, 'id': locale_id, 'th': locale_th, 'tr': locale_tr, 'vi': locale_vi, 'bn': locale_bn }[language]} direction={language === 'ar' ? 'rtl' : 'ltr'} theme={antdTheme(theme)}>
      <AntdApp>
        <Panel />
      </AntdApp>
    </ConfigProvider>
  );
}
