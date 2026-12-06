using System.Collections.Generic;
using System.Linq;
using System.Numerics;

namespace TechShaders.Editor
{
    public class ShaderEditorController
    {
        public List<Templates.ShaderTemplate> AvailableTemplates { get; }
        public Templates.ShaderTemplate ActiveTemplate { get; private set; }
        public Dictionary<string, object> CurrentUniformValues { get; } = new();

        public ShaderEditorController()
        {
            AvailableTemplates = Templates.BuiltInTemplates.GetAll();
            LoadTemplate(AvailableTemplates.First().Id);
        }

        public void LoadTemplate(string templateId)
        {
            var template = AvailableTemplates.FirstOrDefault(t => t.Id == templateId);
            if (template == null) return;

            ActiveTemplate = template;
            CurrentUniformValues.Clear();

            // Populate inspector defaults
            foreach (var prop in template.Properties)
            {
                CurrentUniformValues[prop.UniformName] = prop.DefaultValue;
            }
        }

        public void UpdateUniform(string uniformName, object newValue)
        {
            if (CurrentUniformValues.ContainsKey(uniformName))
            {
                CurrentUniformValues[uniformName] = newValue;
            }
        }
    }
}
