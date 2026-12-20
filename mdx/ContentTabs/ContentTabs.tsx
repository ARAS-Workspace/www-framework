import React from 'react';
import { Tabs, TabList, Tab, TabPanels, TabPanel } from '@carbon/react';
import { useLang } from '@shared/i18n';
import en from './lang/en.json';
import tr from './lang/tr.json';
import './ContentTabs.scss';

// The text of the tabs block: one file for each language, read through useLang.
const lang = { en, tr };

interface TabItem {
  label: string;
  content: React.ComponentType<any> | any;
}

interface ContentTabsProps {
  tabs: TabItem[];
  contained?: boolean;
  className?: string;
}

const ContentTabs: React.FC<ContentTabsProps> = ({ tabs, contained = true, className = '' }) => {
  const t = useLang(lang);

  if (!tabs || tabs.length === 0) {
    return null;
  }

  // The tabs are drawn as tabs on the server too. Carbon writes every panel and
  // hides the ones that are not open, so the document holds all of the content
  // and the browser takes it over as it stands.
  return (
    <div className={`content-tabs ${className}`}>
      <Tabs>
        <TabList aria-label={t.tabList} contained={contained}>
          {tabs.map((tab, index) => (
            <Tab key={`tab-${index}`}>{tab.label}</Tab>
          ))}
        </TabList>
        <TabPanels>
          {tabs.map((tab, index) => {
            const ContentComponent = tab.content;
            return (
              <TabPanel key={`panel-${index}`}>
                <div className="content-tabs__panel">
                  <ContentComponent />
                </div>
              </TabPanel>
            );
          })}
        </TabPanels>
      </Tabs>
    </div>
  );
};

export default ContentTabs;
