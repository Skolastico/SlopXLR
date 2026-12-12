use super::MicProfileAdapter;
use crate::profile::ProfileAdapter;
use anyhow::{Result, bail};
use goxlr_ipc::EqCurve;
use goxlr_types::{DeviceType, EqFrequencies, MiniEqFrequencies};
use goxlr_usb::device::base::FullGoXLRDevice;
use std::collections::HashMap;
use std::hash::Hash;
use strum::IntoEnumIterator;

// Lower the leftmost bands first, then raise bands starting at the right.
// Every intermediate value therefore satisfies the existing neighbour checks.
fn order<K: IntoEnumIterator + Eq + Hash + Copy>(
    old: &HashMap<K, f32>,
    target: &HashMap<K, f32>,
    gains: &HashMap<K, i8>,
) -> Result<Vec<K>> {
    let mut lower = Vec::new();
    let mut higher = Vec::new();
    for id in K::iter() {
        let (Some(hz), Some(_)) = (target.get(&id), gains.get(&id)) else {
            bail!("A curva do equalizador está incompleta.");
        };
        if *hz <= old[&id] {
            lower.push(id);
        } else {
            higher.push(id);
        }
    }
    lower.extend(higher.into_iter().rev());
    Ok(lower)
}

impl MicProfileAdapter {
    pub(crate) fn apply_curve(
        &mut self,
        name: &str,
        model: DeviceType,
        curve: EqCurve,
        profile: &ProfileAdapter,
        usb: &mut dyn FullGoXLRDevice,
    ) -> Result<()> {
        if self.name() != name {
            bail!("O perfil de microfone mudou. Volta a selecionar a curva.");
        }
        match (model, curve) {
            (DeviceType::Mini, EqCurve::Mini { previous, value }) => {
                if self.equalizer_mini_ipc() != previous {
                    bail!("O equalizador mudou. Volta a selecionar a curva.");
                }
                let ids =
                    order::<MiniEqFrequencies>(&previous.frequency, &value.frequency, &value.gain)?;
                let saved = self.profile.equalizer_mini().clone();
                let result = (|| {
                    let mut params = Vec::new();
                    for id in ids {
                        let freq = self.set_mini_eq_freq(id, value.frequency[&id])?;
                        let gain = self.set_mini_eq_gain(id, value.gain[&id])?;
                        params.push((freq, self.get_param_value(freq)));
                        params.push((gain, self.get_param_value(gain)));
                    }
                    usb.set_mic_param(&params)
                })();
                if result.is_err() {
                    *self.profile.equalizer_mini_mut() = saved;
                }
                result
            }
            (DeviceType::Full, EqCurve::Full { previous, value }) => {
                if self.equalizer_ipc() != previous {
                    bail!("O equalizador mudou. Volta a selecionar a curva.");
                }
                let ids =
                    order::<EqFrequencies>(&previous.frequency, &value.frequency, &value.gain)?;
                let saved = self.profile.equalizer().clone();
                let result = (|| {
                    let mut effects = Vec::new();
                    for id in ids {
                        let freq = self.set_eq_freq(id, value.frequency[&id])?;
                        let gain = self.set_eq_gain(id, value.gain[&id])?;
                        effects.push((freq, self.get_effect_value(freq, profile)));
                        effects.push((gain, self.get_effect_value(gain, profile)));
                    }
                    usb.set_effect_values(&effects)
                })();
                if result.is_err() {
                    *self.profile.equalizer_mut() = saved;
                }
                result
            }
            _ => bail!("Curva incompatível com este dispositivo."),
        }
    }
}
