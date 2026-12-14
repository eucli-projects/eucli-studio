use std::path::{Path, PathBuf};

const PERF_LOG_DIR_NAME: &str = "perf-logs";

/// 性能日志目录只能由「已解析的数据目录」推导出来。
///
/// 这条拼接是外壳侧唯一的落点定义：Go 后台写的是同一个 `<dataDir>/perf-logs`，
/// 两边各自从同一个数据目录拼同一段常量，前端无权参与路径。
pub(crate) fn perf_log_dir(data_dir: &Path) -> PathBuf {
    data_dir.join(PERF_LOG_DIR_NAME)
}

/// 打开性能日志目录。
///
/// 参数里不带任何路径：调用方（前端）无权指定目录，
/// 否则「打开日志目录」会变成一个可被借去打开任意目录的动作。
#[tauri::command]
pub fn open_perf_log_dir(app: tauri::AppHandle) -> Result<(), String> {
    let data_dir = crate::data_dir::resolve_data_dir(&app)?;
    let dir = perf_log_dir(&data_dir);
    // 先建目录再打开：还没产生过日志时用户点进来的诉求也是「看到目录」。
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("创建性能日志目录失败: {} ({e})", dir.display()))?;
    open::that(&dir).map_err(|e| format!("打开性能日志目录失败: {} ({e})", dir.display()))
}

#[cfg(test)]
mod tests {
    use super::*;

    // 拼接结果必须恒为 data_dir/perf-logs：任何调用方都改不了这段结构。
    #[test]
    fn perf_log_dir_appends_fixed_subdirectory() {
        let data_dir = PathBuf::from("data-root");
        assert_eq!(perf_log_dir(&data_dir), data_dir.join("perf-logs"));
    }

    // 目录必须是数据目录的直接子目录，不能借相对路径逃到上层去。
    #[test]
    fn perf_log_dir_stays_direct_child_of_data_dir() {
        let data_dir = Path::new("data-root");
        let dir = perf_log_dir(data_dir);
        assert_eq!(dir.parent(), Some(data_dir));
        assert_eq!(dir.file_name(), Some(std::ffi::OsStr::new("perf-logs")));
    }
}
