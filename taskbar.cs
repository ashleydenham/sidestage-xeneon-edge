// Gives a window or a shortcut its own name and icon on the Windows taskbar.
using System;
using System.Runtime.InteropServices;

namespace Sidestage {
    public static class Taskbar {
        [StructLayout(LayoutKind.Sequential, Pack = 4)] struct Key { public Guid Id; public uint Pid; }
        [StructLayout(LayoutKind.Explicit, Size = 24)] struct Value {
            [FieldOffset(0)] public ushort Type;
            [FieldOffset(8)] public IntPtr Text;
        }
        [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface IPropertyStore {
            void GetCount(out uint count);
            void GetAt(uint index, out Key key);
            void GetValue(ref Key key, out Value value);
            void SetValue(ref Key key, ref Value value);
            void Commit();
        }
        [DllImport("shell32.dll", PreserveSig = false)]
        static extern void SHGetPropertyStoreForWindow(IntPtr window, ref Guid iid, out IPropertyStore store);
        [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
        static extern void SHGetPropertyStoreFromParsingName(string path, IntPtr context, int flags, ref Guid iid, out IPropertyStore store);

        static void Set(IPropertyStore store, uint pid, string text) {
            var key = new Key { Id = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"), Pid = pid };
            var value = new Value { Type = 31, Text = Marshal.StringToCoTaskMemUni(text) };
            try { store.SetValue(ref key, ref value); } finally { Marshal.FreeCoTaskMem(value.Text); }
        }

        public static void NameWindow(IntPtr window, string id, string name, string command, string icon) {
            var iid = typeof(IPropertyStore).GUID;
            IPropertyStore store;
            SHGetPropertyStoreForWindow(window, ref iid, out store);
            Set(store, 2, command);
            Set(store, 4, name);
            Set(store, 3, icon);
            Set(store, 5, id);   // last: the taskbar reads the others when this changes
            Marshal.ReleaseComObject(store);
        }

        public static void NameShortcut(string path, string id) {
            var iid = typeof(IPropertyStore).GUID;
            IPropertyStore store;
            SHGetPropertyStoreFromParsingName(path, IntPtr.Zero, 2, ref iid, out store);
            Set(store, 5, id);
            store.Commit();
            Marshal.ReleaseComObject(store);
        }
    }
}
