use anyhow::Result;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

pub const OPENSTATIONS_MASTER_URL: &str = "https://niftyopen.github.io/OpenStations/stations.json";
pub const RADIO_BROWSER_PRIMARY_MIRROR: &str = "https://fi1.api.radio-browser.info";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OpenStation {
    pub id: String,
    pub name: String,
    #[serde(rename = "streamURL")]
    pub stream_url: String,
    pub genre: String,
    pub country: String,
    pub language: String,
    pub bitrate: u32,
    pub codec: String,
    #[serde(default)]
    pub homepage: String,
}

#[derive(Debug, Default)]
pub struct RadioCatalog {
    pub stations: Vec<OpenStation>,
}

impl RadioCatalog {
    pub async fn fetch_openstations() -> Result<Self> {
        let stations: Vec<OpenStation> = reqwest::get(OPENSTATIONS_MASTER_URL)
            .await?
            .error_for_status()?
            .json()
            .await?;
        Ok(Self { stations })
    }

    pub fn by_country(&self) -> BTreeMap<String, Vec<&OpenStation>> {
        let mut map: BTreeMap<String, Vec<&OpenStation>> = BTreeMap::new();
        for st in &self.stations {
            map.entry(st.country.clone()).or_default().push(st);
        }
        map
    }

    pub fn by_style(&self) -> BTreeMap<String, Vec<&OpenStation>> {
        let mut map: BTreeMap<String, Vec<&OpenStation>> = BTreeMap::new();
        for st in &self.stations {
            map.entry(st.genre.clone()).or_default().push(st);
        }
        map
    }

    pub fn by_language(&self) -> BTreeMap<String, Vec<&OpenStation>> {
        let mut map: BTreeMap<String, Vec<&OpenStation>> = BTreeMap::new();
        for st in &self.stations {
            map.entry(st.language.clone()).or_default().push(st);
        }
        map
    }
}
